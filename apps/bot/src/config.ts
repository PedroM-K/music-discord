import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { detectYtdlpPath } from './audio/localYtdlp.js';

if (process.env.BOT_ENV_FILE) {
  const customEnv = path.resolve(process.cwd(), process.env.BOT_ENV_FILE);
  if (fs.existsSync(customEnv)) {
    dotenv.config({ path: customEnv });
  } else {
    const rootCustomEnv = path.resolve(process.cwd(), '../../', process.env.BOT_ENV_FILE);
    if (fs.existsSync(rootCustomEnv)) {
      dotenv.config({ path: rootCustomEnv });
    }
  }
}

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });

export interface BotConfig {
  nodeEnv: string;
  discordBotToken: string;
  discordClientId: string;
  discordDevGuildId: string;
  botInternalSecret: string;
  apiWsUrl: string;
  apiHttpUrl: string;
  healthPort: number;
  ffmpegPath: string;
  ytdlpPath: string;
  defaultInactivityTimeoutMs: number;
}

const INSECURE_DEFAULTS = ['dev-only-insecure', 'change-this-'];

/**
 * Fails fast on startup when NODE_ENV=production and bot secrets/credentials are missing.
 */
export function assertProductionBotConfig(config: BotConfig): void {
  if (config.nodeEnv !== 'production') return;

  const errors: string[] = [];
  if (!config.discordBotToken) errors.push('DISCORD_BOT_TOKEN não configurado.');
  if (
    !config.botInternalSecret ||
    config.botInternalSecret.length < 16 ||
    INSECURE_DEFAULTS.some((p) => config.botInternalSecret.startsWith(p))
  ) {
    errors.push('BOT_INTERNAL_SECRET deve ser uma string aleatória com pelo menos 16 caracteres.');
  }

  if (errors.length > 0) {
    throw new Error(`[Bot] Configuração de produção inválida:\n- ${errors.join('\n- ')}`);
  }
}

export function loadBotConfig(): BotConfig {
  return {
    nodeEnv: process.env.NODE_ENV ?? 'development',
    discordBotToken: process.env.DISCORD_BOT_TOKEN ?? '',
    discordClientId: process.env.DISCORD_CLIENT_ID ?? '',
    discordDevGuildId: process.env.DISCORD_DEV_GUILD_ID ?? '',
    botInternalSecret:
      process.env.BOT_INTERNAL_SECRET ?? 'dev-only-insecure-bot-secret-change-in-production',
    apiWsUrl: process.env.BOT_API_WS_URL ?? 'ws://localhost:4000/ws/bot',
    apiHttpUrl: process.env.BOT_API_HTTP_URL ?? 'http://localhost:4000',
    healthPort: Number(process.env.BOT_HEALTH_PORT ?? 4001),
    ffmpegPath: process.env.FFMPEG_PATH ?? 'ffmpeg',
    ytdlpPath: detectYtdlpPath(process.env.YTDLP_PATH),
    defaultInactivityTimeoutMs: Number(process.env.INACTIVITY_TIMEOUT_MS ?? 300000),
  };
}
