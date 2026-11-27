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
  soundcloudClientId: string;
  rateLimitWindowMs: number;
  rateLimitMaxRequests: number;
}

export function loadConfig(): ApiConfig {
  const storageDriverRaw = (process.env.STORAGE_DRIVER ?? 'supabase').toLowerCase();
  const storageDriver: StorageDriver =
    storageDriverRaw === 'sqlite' ? 'sqlite' : 'supabase';

  return {
    nodeEnv: process.env.NODE_ENV ?? 'development',
    port: Number(process.env.PORT ?? 4000),
    apiUrl: process.env.API_URL ?? 'http://localhost:4000',
    appUrl: process.env.APP_URL ?? 'http://localhost:5173',
    sessionSecret:
      process.env.SESSION_SECRET ?? 'dev-only-insecure-session-secret-change-in-production',
    botInternalSecret:
      process.env.BOT_INTERNAL_SECRET ?? 'dev-only-insecure-bot-secret-change-in-production',
    discordClientId: process.env.DISCORD_CLIENT_ID ?? '',
    discordClientSecret: process.env.DISCORD_CLIENT_SECRET ?? '',
    discordRedirectUri:
      process.env.DISCORD_REDIRECT_URI ?? 'http://localhost:4000/api/auth/discord/callback',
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
    soundcloudClientId: process.env.SOUNDCLOUD_CLIENT_ID ?? '',
    rateLimitWindowMs: Number(process.env.RATE_LIMIT_WINDOW_MS ?? 60000),
    rateLimitMaxRequests: Number(process.env.RATE_LIMIT_MAX_REQUESTS ?? 120),
  };
}
