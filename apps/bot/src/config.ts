import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });

export interface BotConfig {
  discordBotToken: string;
  discordClientId: string;
  discordDevGuildId: string;
  botInternalSecret: string;
  apiWsUrl: string;
  apiHttpUrl: string;
  healthPort: number;
  ffmpegPath: string;
  defaultInactivityTimeoutMs: number;
}

export function loadBotConfig(): BotConfig {
  return {
    discordBotToken: process.env.DISCORD_BOT_TOKEN ?? '',
    discordClientId: process.env.DISCORD_CLIENT_ID ?? '',
    discordDevGuildId: process.env.DISCORD_DEV_GUILD_ID ?? '',
    botInternalSecret:
      process.env.BOT_INTERNAL_SECRET ?? 'dev-only-insecure-bot-secret-change-in-production',
    apiWsUrl: process.env.BOT_API_WS_URL ?? 'ws://localhost:4000/ws/bot',
    apiHttpUrl: process.env.BOT_API_HTTP_URL ?? 'http://localhost:4000',
    healthPort: Number(process.env.BOT_HEALTH_PORT ?? 4001),
    ffmpegPath: process.env.FFMPEG_PATH ?? 'ffmpeg',
    defaultInactivityTimeoutMs: Number(process.env.INACTIVITY_TIMEOUT_MS ?? 300000),
  };
}
