import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });

export type StorageDriver = 'supabase' | 'sqlite';

export interface ApiConfig {
  nodeEnv: string;
  port: number;
  apiUrl: string;
  appUrl: string;
  sessionSecret: string;
  botInternalSecret: string;
  discordClientId: string;
  discordClientSecret: string;
  discordRedirectUri: string;
  discordBotToken: string;
  storageDriver: StorageDriver;
  supabaseUrl: string;
  supabaseServiceRoleKey: string;
  supabaseStorageBucket: string;
  sqlitePath: string;
  localUploadDir: string;
  maxUploadMb: number;
  inactivityTimeoutMs: number;
  ffprobePath: string;
  spotifyClientId: string;
  spotifyClientSecret: string;
  youtubeApiKey: string;
  ytdlpPath: string;
  ytdlpCookiesPath: string;
  ytdlpCookiesB64: string;
  soundcloudClientId: string;
  rateLimitWindowMs: number;
  rateLimitMaxRequests: number;
}

const INSECURE_DEFAULTS = [
  'dev-only-insecure',
  'change-this-',
];

function isWeakSecret(secret: string): boolean {
  return (
    !secret ||
    secret.length < 16 ||
    INSECURE_DEFAULTS.some((prefix) => secret.startsWith(prefix))
  );
}

/**
 * Fails fast on startup when NODE_ENV=production and required secrets/URLs
 * are missing or left on insecure development placeholders.
 */
export function assertProductionConfig(config: ApiConfig): void {
  if (config.nodeEnv !== 'production') return;

  const errors: string[] = [];
  if (isWeakSecret(config.sessionSecret)) {
    errors.push('SESSION_SECRET deve ser uma string aleatória com pelo menos 16 caracteres.');
  }
  if (isWeakSecret(config.botInternalSecret)) {
    errors.push('BOT_INTERNAL_SECRET deve ser uma string aleatória com pelo menos 16 caracteres.');
  }
  if (!config.discordBotToken) errors.push('DISCORD_BOT_TOKEN não configurado.');
  if (!config.discordClientId) errors.push('DISCORD_CLIENT_ID não configurado.');
  if (!config.discordClientSecret) errors.push('DISCORD_CLIENT_SECRET não configurado.');
  if (!config.discordRedirectUri) errors.push('DISCORD_REDIRECT_URI não configurado.');
  if (!config.appUrl || !/^https?:\/\//i.test(config.appUrl)) {
    errors.push('APP_URL deve começar com https:// ou http://.');
  }
  if (config.storageDriver === 'supabase') {
    if (!config.supabaseUrl) errors.push('SUPABASE_URL não configurado.');
    if (!config.supabaseServiceRoleKey) errors.push('SUPABASE_SERVICE_ROLE_KEY não configurado.');
  }

  if (errors.length > 0) {
    throw new Error(`[API] Configuração de produção inválida:\n- ${errors.join('\n- ')}`);
  }
}

export function loadConfig(): ApiConfig {
  const storageDriverRaw = (process.env.STORAGE_DRIVER ?? 'supabase').toLowerCase();
  const storageDriver: StorageDriver =
    storageDriverRaw === 'sqlite' ? 'sqlite' : 'supabase';
  const renderExternalUrl = (process.env.RENDER_EXTERNAL_URL ?? '').trim().replace(/\/+$/, '');

  return {
    nodeEnv: process.env.NODE_ENV ?? 'development',
    port: Number(process.env.PORT ?? 4000),
    apiUrl: process.env.API_URL || renderExternalUrl || 'http://localhost:4000',
    appUrl: process.env.APP_URL || renderExternalUrl || 'http://localhost:5173',
    sessionSecret:
      process.env.SESSION_SECRET ?? 'dev-only-insecure-session-secret-change-in-production',
    botInternalSecret:
      process.env.BOT_INTERNAL_SECRET ?? 'dev-only-insecure-bot-secret-change-in-production',
    discordClientId: process.env.DISCORD_CLIENT_ID ?? '',
    discordClientSecret: process.env.DISCORD_CLIENT_SECRET ?? '',
    discordRedirectUri:
      process.env.DISCORD_REDIRECT_URI ||
      (renderExternalUrl
        ? `${renderExternalUrl}/api/auth/discord/callback`
        : 'http://localhost:4000/api/auth/discord/callback'),
    discordBotToken: process.env.DISCORD_BOT_TOKEN ?? '',
    storageDriver,
    supabaseUrl: process.env.SUPABASE_URL ?? '',
    supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? '',
    supabaseStorageBucket: process.env.SUPABASE_STORAGE_BUCKET ?? 'audio-tracks',
    sqlitePath: process.env.SQLITE_PATH ?? path.resolve(process.cwd(), 'data/music-discord.sqlite'),
    localUploadDir: process.env.LOCAL_UPLOAD_DIR ?? path.resolve(process.cwd(), 'uploads'),
    maxUploadMb: Number(process.env.MAX_UPLOAD_MB ?? 25),
    inactivityTimeoutMs: Number(process.env.INACTIVITY_TIMEOUT_MS ?? 300000),
    ffprobePath: process.env.FFPROBE_PATH ?? 'ffprobe',
    spotifyClientId: process.env.SPOTIFY_CLIENT_ID ?? '',
    spotifyClientSecret: process.env.SPOTIFY_CLIENT_SECRET ?? '',
    youtubeApiKey: process.env.YOUTUBE_API_KEY ?? '',
    ytdlpPath: process.env.YTDLP_PATH ?? '',
    ytdlpCookiesPath: process.env.YTDLP_COOKIES_PATH ?? '',
    ytdlpCookiesB64: process.env.YTDLP_COOKIES_B64 ?? '',
    soundcloudClientId: process.env.SOUNDCLOUD_CLIENT_ID ?? '',
    rateLimitWindowMs: Number(process.env.RATE_LIMIT_WINDOW_MS ?? 60000),
    rateLimitMaxRequests: Number(process.env.RATE_LIMIT_MAX_REQUESTS ?? 120),
  };
}
