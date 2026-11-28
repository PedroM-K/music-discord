import {
  EmbedBuilder,
  GuildMember,
  PermissionFlagsBits,
  type ChatInputCommandInteraction,
} from 'discord.js';
import {
  formatTimestamp,
  parseTimestamp,
  validateClipRange,
  type AudioFilter,
  type GuildRuntimeState,
  type GuildSettings,
  type ProviderResolveResult,
  type ProviderSearchResult,
  type RepeatMode,
} from '@music-discord/shared';
import type { ApiBridge } from '../apiBridge.js';
import type { GuildPlayer } from '../audio/guildPlayer.js';

function canControlPlayback(
  member: GuildMember,
  botVoiceChannelId: string | null
): { ok: boolean; reason?: string } {
  const isAdmin =
    member.permissions.has(PermissionFlagsBits.Administrator) ||
    member.permissions.has(PermissionFlagsBits.ManageGuild) ||
    member.permissions.has(PermissionFlagsBits.ManageChannels);

  if (isAdmin) return { ok: true };

  const userVoiceId = member.voice.channelId;
  if (!userVoiceId) {
    return {
      ok: false,
      reason: 'Entre em um canal de voz (ou tenha permissão de Gerenciar Servidor) para controlar o bot.',
    };
  }
  if (botVoiceChannelId && botVoiceChannelId !== userVoiceId) {
    return {
      ok: false,
      reason: 'Você precisa estar no mesmo canal de voz que o bot para executar este comando.',
    };
  }
  return { ok: true };
}

export async function handleSlashCommand(
  interaction: ChatInputCommandInteraction,
  getOrCreatePlayer: (guildId: string) => GuildPlayer,
  apiBridge: ApiBridge,
  getUptimeMs: () => number
): Promise<void> {
  if (!interaction.guild || !interaction.member || !(interaction.member instanceof GuildMember)) {
    await interaction.reply({ content: 'Este comando só funciona dentro de um servidor.', ephemeral: true });
    return;
  }

  const guildId = interaction.guild.id;
  const member = interaction.member;
  const player = getOrCreatePlayer(guildId);
  const runtime = player.getRuntimeState(getUptimeMs());

  const cmd = interaction.commandName;

  // Read-only commands allowed to any server member
  if (cmd !== 'queue' && cmd !== 'nowplaying' && cmd !== 'lyrics') {
    const perm = canControlPlayback(member, runtime.connectedVoiceChannelId);
    if (!perm.ok) {
      await interaction.reply({ content: perm.reason!, ephemeral: true });
      return;
    }
  }

  switch (cmd) {
    case 'join': {
      const voiceChannelId = member.voice.channelId;
      if (!voiceChannelId) {
        await interaction.reply({ content: 'Entre em um canal de voz primeiro.', ephemeral: true });
        return;
      }
      await interaction.deferReply();
      await player.joinChannel(voiceChannelId);
      await interaction.editReply(`Conectado ao canal de voz **${member.voice.channel?.name}**.`);
      return;
    }

    case 'leave': {
      player.leaveChannel();
      await interaction.reply('Desconectado do canal de voz.');
      return;
    }

    case 'play': {
      const query = interaction.options.getString('musica', true);
      const inicioRaw = interaction.options.getString('inicio');
      const fimRaw = interaction.options.getString('fim');

      let startMs: number | null = null;
      let endMs: number | null = null;
      try {
        startMs = parseTimestamp(inicioRaw);
        endMs = parseTimestamp(fimRaw);
      } catch (err) {
        await interaction.reply({
          content: err instanceof Error ? err.message : 'Formato de tempo inválido.',
          ephemeral: true,
        });
        return;
      }

      const preCheck = validateClipRange(startMs, endMs);
      if (!preCheck.valid) {
        await interaction.reply({ content: preCheck.error!, ephemeral: true });
        return;
      }

      await interaction.deferReply();

      if (!runtime.connectedVoiceChannelId && member.voice.channelId) {
        await player.joinChannel(member.voice.channelId);
      }

      const lookup = await apiBridge.internalRequest<
        | { mode: 'url'; resolved: ProviderResolveResult }
        | { mode: 'search'; results: ProviderSearchResult[] }
      >('/api/internal/providers/resolve-or-search', {
        method: 'POST',
        body: JSON.stringify({ query }),
      });

      let chosen: {
        title: string;
        artist: string;
        coverUrl: string | null;
        durationMs: number | null;
        source: ProviderResolveResult['source'];
        storageKind: ProviderResolveResult['storageKind'];
        sourceUrl: string | null;
        playable: boolean;
        complianceNote: string | null;
      } | null = null;

      if (lookup.mode === 'url') {
        const keepRefUrl =
          lookup.resolved.source === 'youtube' ||
          lookup.resolved.source === 'youtube_music' ||
          lookup.resolved.source === 'soundcloud';
        chosen = {
          title: lookup.resolved.title,
          artist: lookup.resolved.artist,
          coverUrl: lookup.resolved.coverUrl,
          durationMs: lookup.resolved.durationMs,
          source: lookup.resolved.source,
          storageKind: lookup.resolved.storageKind,
          sourceUrl: keepRefUrl
            ? lookup.resolved.externalUrl
            : (lookup.resolved.streamUrl ?? lookup.resolved.externalUrl),
          playable: lookup.resolved.playable,
          complianceNote: lookup.resolved.complianceNote,
        };
      } else {
        const first = lookup.results[0];
        if (!first) {
          await interaction.editReply(`Nenhum resultado compatível encontrado para "${query}".`);
          return;
        }
        const keepRefUrl =
          first.source === 'youtube' ||
          first.source === 'youtube_music' ||
          first.source === 'soundcloud';
        chosen = {
          title: first.title,
          artist: first.artist,
          coverUrl: first.coverUrl,
          durationMs: first.durationMs,
          source: first.source,
          storageKind: first.storageKind,
          sourceUrl: keepRefUrl ? first.externalUrl : (first.streamUrl ?? first.externalUrl),
          playable: first.playable,
          complianceNote: first.complianceNote,
        };
      }

      if (!chosen.playable || !chosen.sourceUrl) {
        await interaction.editReply(
          `**${chosen.title}** (${chosen.source}) não pode ser transmitida diretamente:\n${
            chosen.complianceNote || 'Fonte protegida por DRM ou indisponível.'
          }\nUse o painel web para enviar um arquivo próprio ou pesquisar em fontes compatíveis.`
        );
        return;
      }

      const durationCheck = validateClipRange(startMs, endMs, chosen.durationMs);
      if (!durationCheck.valid) {
        await interaction.editReply(durationCheck.error!);
        return;
      }

      const { state } = await apiBridge.internalRequest<{ state: GuildRuntimeState }>(
        `/api/internal/guilds/${guildId}/enqueue`,
        {
          method: 'POST',
          body: JSON.stringify({
            title: chosen.title,
            artist: chosen.artist,
            coverUrl: chosen.coverUrl,
            durationMs: chosen.durationMs,
            source: chosen.source,
            storageKind: chosen.storageKind,
            sourceUrl: chosen.sourceUrl,
            startMs: durationCheck.startMs,
            endMs: durationCheck.endMs,
            requestedByUserId: member.id,
            requestedByName: member.displayName,
          }),
        }
      );

      const segmentDesc =
        durationCheck.startMs !== null || durationCheck.endMs !== null
          ? ` | Trecho: **${formatTimestamp(durationCheck.startMs ?? 0, true)}** → **${
              durationCheck.endMs !== null ? formatTimestamp(durationCheck.endMs, true) : 'fim'
            }**`
          : '';

      await interaction.editReply(
        `Adicionada à fila: **${chosen.title}** — ${chosen.artist}${segmentDesc} (posição #${state.queue.length}).`
      );
      return;
    }

    case 'pause': {
      const ok = player.pause();
      await interaction.reply(ok ? 'Reprodução pausada.' : 'Nenhuma música está tocando no momento.');
      return;
    }

    case 'resume': {
      const ok = player.resume();
      await interaction.reply(ok ? 'Reprodução retomada.' : 'A reprodução não está pausada.');
      return;
    }

    case 'skip': {
      await interaction.deferReply();
      await apiBridge.internalRequest(`/api/internal/guilds/${guildId}/skip`, { method: 'POST' });
      await interaction.editReply('Pulando para a próxima música.');
      return;
    }

    case 'previous': {
      await interaction.deferReply();
      await apiBridge.internalRequest(`/api/internal/guilds/${guildId}/previous`, {
        method: 'POST',
      });
      await interaction.editReply('Retornando para a música anterior.');
      return;
    }

    case 'stop': {
      await interaction.deferReply();
      player.stopPlayback();
      await apiBridge.internalRequest(`/api/internal/guilds/${guildId}/stop`, { method: 'POST' });
      await interaction.editReply('Reprodução encerrada e fila limpa.');
      return;
    }

    case 'volume': {
      const exact = interaction.options.getInteger('porcentagem');
      const delta = interaction.options.getInteger('ajuste');

      const { settings } = await apiBridge.internalRequest<{ settings: GuildSettings }>(
        `/api/internal/guilds/${guildId}/snapshot`
      );

      if (exact === null && delta === null) {
        await interaction.reply(`Volume atual do servidor: **${settings.volume}%**.`);
        return;
      }

      const target =
        exact !== null
          ? exact
          : Math.max(0, Math.min(150, settings.volume + (delta ?? 0)));

      await apiBridge.internalRequest(`/api/internal/guilds/${guildId}/settings`, {
        method: 'PATCH',
        body: JSON.stringify({ volume: target }),
      });

      await interaction.reply(`Volume ajustado gradualmente para **${target}%**.`);
      return;
    }

    case 'shuffle': {
      const { settings } = await apiBridge.internalRequest<{ settings: GuildSettings }>(
        `/api/internal/guilds/${guildId}/snapshot`
      );
      const nextShuffle = !settings.shuffle;
      await apiBridge.internalRequest(`/api/internal/guilds/${guildId}/settings`, {
        method: 'PATCH',
        body: JSON.stringify({ shuffle: nextShuffle }),
      });
      await interaction.reply(
        nextShuffle ? 'Modo aleatório **ativado**.' : 'Modo aleatório **desativado**.'
      );
      return;
    }

    case 'repeat': {
      const mode = interaction.options.getString('modo', true) as RepeatMode;
      await apiBridge.internalRequest(`/api/internal/guilds/${guildId}/settings`, {
        method: 'PATCH',
        body: JSON.stringify({ repeatMode: mode }),
      });
      const label =
        mode === 'off' ? 'Desativado' : mode === 'track' ? 'Música atual' : 'Fila / Playlist';
      await interaction.reply(`Modo de repetição definido para: **${label}**.`);
      return;
    }

    case 'queue': {
      const { state } = await apiBridge.internalRequest<{ state: GuildRuntimeState }>(
        `/api/internal/guilds/${guildId}/snapshot`
      );
      if (state.queue.length === 0) {
        await interaction.reply('A fila está vazia.');
        return;
      }
      const lines = state.queue.slice(0, 12).map((item, idx) => {
        const clip =
          item.startMs !== null || item.endMs !== null
            ? ` [${formatTimestamp(item.startMs ?? 0)} → ${
                item.endMs !== null ? formatTimestamp(item.endMs) : 'fim'
              }]`
            : '';
        const prefix = idx === 0 ? '▶ ' : `${idx + 1}. `;
        return `${prefix}**${item.title}** — ${item.artist}${clip}`;
      });
      const extra =
        state.queue.length > 12 ? `\n… e mais ${state.queue.length - 12} faixa(s).` : '';
      const embed = new EmbedBuilder()
        .setTitle(`Fila de reprodução (${state.queue.length})`)
        .setDescription(lines.join('\n') + extra)
        .setColor(0x2563eb);
      await interaction.reply({ embeds: [embed] });
      return;
    }

    case 'nowplaying': {
      const { state } = await apiBridge.internalRequest<{ state: GuildRuntimeState }>(
        `/api/internal/guilds/${guildId}/snapshot`
      );
      const track = state.currentTrack;
      if (!track) {
        await interaction.reply('Nenhuma música está em reprodução no momento.');
        return;
      }

      const pos = formatTimestamp(state.positionMs);
      const dur = track.endMs
        ? formatTimestamp(track.endMs)
        : track.durationMs
          ? formatTimestamp(track.durationMs)
          : '--:--';

      const clipText =
        track.startMs !== null || track.endMs !== null
          ? `${formatTimestamp(track.startMs ?? 0, true)} → ${
              track.endMs !== null ? formatTimestamp(track.endMs, true) : 'fim'
            }`
          : 'Faixa completa';

      const embed = new EmbedBuilder()
        .setTitle(track.title)
        .setDescription(`Artista: **${track.artist}**`)
        .addFields(
          { name: 'Progresso', value: `${pos} / ${dur}`, inline: true },
          { name: 'Volume', value: `${state.volume}%`, inline: true },
          { name: 'Trecho', value: clipText, inline: true }
        )
        .setColor(0x10b981);

      if (track.coverUrl) {
        embed.setThumbnail(track.coverUrl);
      }

      await interaction.reply({ embeds: [embed] });
      return;
    }

    case 'seek': {
      const raw = interaction.options.getString('tempo', true);
      let ms: number | null = null;
      try {
        ms = parseTimestamp(raw);
      } catch (err) {
        await interaction.reply({
          content: err instanceof Error ? err.message : 'Formato de tempo inválido.',
          ephemeral: true,
        });
        return;
      }
      if (ms === null) {
        await interaction.reply({ content: 'Informe um tempo válido (ex: 01:15).', ephemeral: true });
        return;
      }
      player.seek(ms);
      await interaction.reply(`Posição ajustada para **${formatTimestamp(ms, true)}**.`);
      return;
    }

    case 'filter': {
      const filter = interaction.options.getString('efeito', true) as AudioFilter;
      await apiBridge.internalRequest(`/api/internal/guilds/${guildId}/settings`, {
        method: 'PATCH',
        body: JSON.stringify({ audioFilter: filter }),
      });
      player.setFilter(filter);
      await interaction.reply(`Filtro de áudio definido para: **${filter}**.`);
      return;
    }

    case '247': {
      const { settings } = await apiBridge.internalRequest<{ settings: GuildSettings }>(
        `/api/internal/guilds/${guildId}/snapshot`
      );
      const next = !settings.stay247;
      await apiBridge.internalRequest(`/api/internal/guilds/${guildId}/settings`, {
        method: 'PATCH',
        body: JSON.stringify({ stay247: next }),
      });
      await interaction.reply(
        next
          ? 'Modo **24/7 ativado**: o bot não desconectará por inatividade.'
          : 'Modo **24/7 desativado**.'
      );
      return;
    }

    case 'lyrics': {
      const customQuery = interaction.options.getString('musica');
      await interaction.deferReply();
      const { state } = await apiBridge.internalRequest<{ state: GuildRuntimeState }>(
        `/api/internal/guilds/${guildId}/snapshot`
      );
      const title = customQuery || state.currentTrack?.title;
      const artist = customQuery ? '' : (state.currentTrack?.artist ?? '');
      if (!title) {
        await interaction.editReply('Nenhuma música em reprodução. Informe o nome da música no comando.');
        return;
      }
      const cleanTitle = title.replace(/\([^)]*\)|\[[^\]]*\]/g, '').trim() || title;
      const url = new URL('https://lrclib.net/api/search');
      url.searchParams.set('track_name', cleanTitle);
      if (artist && !artist.includes('Desconhecido') && !artist.includes('Referência')) {
        url.searchParams.set('artist_name', artist);
      }
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      const list = res.ok
        ? ((await res.json()) as Array<{
            trackName?: string;
            artistName?: string;
            plainLyrics?: string | null;
          }>)
        : [];
      const best = list.find((i) => i.plainLyrics);
      if (!best?.plainLyrics) {
        await interaction.editReply(`Não encontrei letra disponível para **${cleanTitle}**.`);
        return;
      }
      const excerpt = best.plainLyrics.slice(0, 3900);
      const embed = new EmbedBuilder()
        .setTitle(`${best.trackName || cleanTitle} — ${best.artistName || artist}`)
        .setDescription(excerpt)
        .setColor(0x3b82f6)
        .setFooter({ text: 'Fonte: LRCLIB' });
      await interaction.editReply({ embeds: [embed] });
      return;
    }
  }
}
