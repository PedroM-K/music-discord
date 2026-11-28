import http from 'node:http';
import { Client, Events, GatewayIntentBits, REST, Routes } from 'discord.js';
import type { BotCommand } from '@music-discord/shared';
import { ApiBridge } from './apiBridge.js';
import { GuildPlayer } from './audio/guildPlayer.js';
import {
  canHandleExternalMediaUrl,
  resolveUrlWithLocalYtdlp,
  searchYoutubeWithLocalYtdlp,
} from './audio/localYtdlp.js';
import { slashCommandDefinitions } from './commands/definitions.js';
import { handleSlashCommand } from './commands/handler.js';
import { assertProductionBotConfig, loadBotConfig } from './config.js';

const config = loadBotConfig();
assertProductionBotConfig(config);
const startedAt = Date.now();
const getUptimeMs = () => Date.now() - startedAt;

if (!config.discordBotToken) {
  console.error(
    '[Bot] DISCORD_BOT_TOKEN não configurado. Preencha o .env antes de iniciar o bot.'
  );
  process.exit(1);
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates],
});

const players = new Map<string, GuildPlayer>();
const initialSnapshotHandled = new Set<string>();

const apiBridge = new ApiBridge(config, {
  getGuildIds: () => Array.from(client.guilds.cache.keys()),
  getUptimeMs,
  supportsLocalYtdlp: () => Boolean(config.ytdlpPath),
  onResolveUrl: async (url: string) => {
    if (!config.ytdlpPath) {
      throw new Error('yt-dlp não está disponível localmente no agente do bot.');
    }
    return resolveUrlWithLocalYtdlp(config.ytdlpPath, url);
  },
  onSearchYoutube: async (query: string, limit = 6) => {
    if (!config.ytdlpPath) return [];
    return searchYoutubeWithLocalYtdlp(config.ytdlpPath, query, limit);
  },
  onGuildSnapshot: async (guildId, queue, settings, currentTrack, voiceChannelId) => {
    const guild = client.guilds.cache.get(guildId);
    if (!guild) return;
    const player = getOrCreatePlayer(guildId);
    player.applySnapshot(queue, settings, currentTrack);
    if (!initialSnapshotHandled.has(guildId)) {
      initialSnapshotHandled.add(guildId);
      if (
        voiceChannelId &&
        settings.stay247 &&
        settings.recoverQueueOnRestart &&
        !player.isConnected()
      ) {
        player.joinChannel(voiceChannelId).catch((err) => {
          console.warn(`[Bot:${guildId}] Falha ao reconectar no canal 24/7:`, err);
        });
      }
    }
  },
  onCommand: async (command: BotCommand) => {
    try {
      const player = getOrCreatePlayer(command.guildId);
      switch (command.type) {
        case 'join':
          await player.joinChannel(command.voiceChannelId);
          return { ok: true };
        case 'leave':
          player.leaveChannel();
          return { ok: true };
        case 'play_now':
        case 'play_queue_item':
          await player.playQueueItem(command.queueItemId);
          return { ok: true };
        case 'pause':
          player.pause();
          return { ok: true };
        case 'resume':
          player.resume();
          return { ok: true };
        case 'skip':
          player.skip();
          return { ok: true };
        case 'stop':
          player.stopPlayback();
          return { ok: true };
        case 'set_volume':
          player.setVolume(command.volume, command.gradual ?? true);
          return { ok: true };
        case 'seek':
          player.seek(command.positionMs);
          return { ok: true };
        case 'set_filter':
          player.setFilter(command.filter);
          return { ok: true };
        case 'sync_state':
          pushGuildState(command.guildId);
          return { ok: true };
        default:
          return { ok: true };
      }
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Falha ao executar comando no bot.',
      };
    }
  },
});

function pushGuildState(guildId: string): void {
  const player = players.get(guildId);
  if (!player) return;
  apiBridge.send({
    type: 'bot:guild_state',
    state: player.getRuntimeState(getUptimeMs()),
  });
}

function getOrCreatePlayer(guildId: string): GuildPlayer {
  let player = players.get(guildId);
  if (player) return player;

  const guild = client.guilds.cache.get(guildId);
  if (!guild) {
    throw new Error(`Servidor Discord ${guildId} não encontrado no cache do bot.`);
  }

  player = new GuildPlayer(guild, config, {
    onStateChanged: (gId) => pushGuildState(gId),
    onTrackFinished: (gId, finishedQueueItemId, reason, errorMessage) => {
      apiBridge.send({
        type: 'bot:track_finished',
        guildId: gId,
        finishedQueueItemId,
        reason,
        errorMessage,
      });
    },
    resolveExternalStreamUrl: async (url: string) => {
      if (config.ytdlpPath && canHandleExternalMediaUrl(url)) {
        try {
          const local = await resolveUrlWithLocalYtdlp(config.ytdlpPath, url);
          if (local.playable && local.streamUrl) {
            return local.streamUrl;
          }
        } catch (err) {
          console.warn(
            `[Bot:${guildId}] Falha no yt-dlp local, tentando fallback da API:`,
            err instanceof Error ? err.message : err
          );
        }
      }

      const res = await apiBridge.internalRequest<{
        mode: 'url';
        resolved: { playable: boolean; streamUrl: string | null; complianceNote: string | null };
      }>('/api/internal/providers/resolve-or-search', {
        method: 'POST',
        body: JSON.stringify({ query: url }),
      });
      if (!res.resolved.playable || !res.resolved.streamUrl) {
        throw new Error(
          res.resolved.complianceNote || 'Fonte externa indisponível para reprodução.'
        );
      }
      return res.resolved.streamUrl;
    },
  });
  players.set(guildId, player);
  return player;
}

async function registerSlashCommands(): Promise<void> {
  if (!config.discordClientId) {
    console.warn('[Bot] DISCORD_CLIENT_ID não definido; pulando registro automático de slash commands.');
    return;
  }
  const rest = new REST({ version: '10' }).setToken(config.discordBotToken);
  try {
    if (config.discordDevGuildId) {
      await rest.put(
        Routes.applicationGuildCommands(config.discordClientId, config.discordDevGuildId),
        { body: slashCommandDefinitions }
      );
      console.log(`[Bot] Slash commands registrados no servidor de desenvolvimento ${config.discordDevGuildId}.`);
    } else {
      await rest.put(Routes.applicationCommands(config.discordClientId), {
        body: slashCommandDefinitions,
      });
      console.log('[Bot] Slash commands globais registrados com sucesso.');
    }
  } catch (err) {
    console.error('[Bot] Erro ao registrar slash commands:', err);
  }
}

client.once(Events.ClientReady, async (readyClient) => {
  console.log(`[Bot] Online como ${readyClient.user.tag} em ${readyClient.guilds.cache.size} servidor(es).`);
  if (config.ytdlpPath) {
    console.log(`[Bot] Resolução local de YouTube/SoundCloud ativa via ${config.ytdlpPath}`);
  }
  await registerSlashCommands();
  for (const guild of readyClient.guilds.cache.values()) {
    getOrCreatePlayer(guild.id);
    pushGuildState(guild.id);
  }
  apiBridge.start();
});

client.on(Events.GuildCreate, (guild) => {
  getOrCreatePlayer(guild.id);
  pushGuildState(guild.id);
});

client.on(Events.VoiceStateUpdate, (oldState, newState) => {
  const guildId = newState.guild.id || oldState.guild.id;
  const player = players.get(guildId);
  if (player) {
    player.handleVoiceChannelOccupancyChange();
    pushGuildState(guildId);
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) return;
  try {
    await handleSlashCommand(interaction, getOrCreatePlayer, apiBridge, getUptimeMs);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao executar comando.';
    console.error(`[Bot] Erro no comando /${interaction.commandName}:`, err);
    if (interaction.deferred || interaction.replied) {
      await interaction.editReply(`Erro: ${msg}`).catch(() => {});
    } else {
      await interaction.reply({ content: `Erro: ${msg}`, ephemeral: true }).catch(() => {});
    }
  }
});

// HTTP Health Check server for Railway / Render / VPS monitoring
const healthServer = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        status: 'ok',
        discordReady: client.isReady(),
        wsConnected: apiBridge.isConnected(),
        guilds: client.guilds.cache.size,
        uptimeMs: getUptimeMs(),
      })
    );
    return;
  }
  res.writeHead(404);
  res.end();
});

healthServer.listen(config.healthPort, () => {
  console.log(`[Bot] Health check ativo em http://localhost:${config.healthPort}/health`);
});

client.login(config.discordBotToken).catch((err) => {
  console.error('[Bot] Falha no login do Discord:', err);
  process.exit(1);
});

async function shutdown(signal: string): Promise<void> {
  console.log(`[Bot] Recebido ${signal}. Encerrando conexões de voz com segurança...`);
  for (const player of players.values()) {
    player.destroy();
  }
  apiBridge.stop();
  healthServer.close();
  client.destroy();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => {
  console.error('[Bot] Unhandled Rejection:', reason);
});
