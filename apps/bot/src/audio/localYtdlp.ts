import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { MusicSource, ProviderResolveResult, ProviderSearchResult } from '@music-discord/shared';

const execFileAsync = promisify(execFile);

/**
 * Resolves the yt-dlp binary path from explicit configuration, PATH, or common Windows install paths.
 */
export function detectYtdlpPath(configuredPath?: string): string {
  const trimmed = configuredPath?.trim();
  if (trimmed) {
    if (fs.existsSync(trimmed) || !trimmed.includes(path.sep)) {
      return trimmed;
    }
  }

  const probeNames = process.platform === 'win32' ? ['yt-dlp.exe', 'yt-dlp'] : ['yt-dlp'];
  const locator = process.platform === 'win32' ? 'where.exe' : 'which';
  for (const name of probeNames) {
    try {
      const found = execFileSync(locator, [name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
        .split(/\r?\n/)[0]
        ?.trim();
      if (found) return found;
    } catch {
      // keep probing fallback folders
    }
  }

  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA ?? '';
    const candidateDirs = [
      path.join(localAppData, 'Python'),
      path.join(localAppData, 'Programs', 'Python'),
    ];
    for (const rootDir of candidateDirs) {
      if (!rootDir || !fs.existsSync(rootDir)) continue;
      try {
        for (const sub of fs.readdirSync(rootDir)) {
          const exe = path.join(rootDir, sub, 'Scripts', 'yt-dlp.exe');
          if (fs.existsSync(exe)) return exe;
        }
      } catch {
        // ignore unreadable directories
      }
    }
  }

  return '';
}

export function canHandleExternalMediaUrl(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return (
      host === 'youtube.com' ||
      host === 'www.youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'music.youtube.com' ||
      host === 'youtu.be' ||
      host === 'soundcloud.com' ||
      host === 'www.soundcloud.com' ||
      host === 'on.soundcloud.com'
    );
  } catch {
    return false;
  }
}

function detectSource(rawUrl: string): MusicSource {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    if (host === 'music.youtube.com') return 'youtube_music';
    if (host.includes('soundcloud.com')) return 'soundcloud';
    return 'youtube';
  } catch {
    return 'youtube';
  }
}

interface YtDlpEntry {
  id?: string;
  url?: string;
  webpage_url?: string;
  title?: string;
  uploader?: string;
  channel?: string;
  thumbnail?: string;
  thumbnails?: Array<{ url?: string }>;
  duration?: number;
}

/**
 * Resolves a playable direct audio stream URL on the bot's own residential network using yt-dlp.
 */
export async function resolveUrlWithLocalYtdlp(
  ytdlpPath: string,
  rawUrl: string
): Promise<ProviderResolveResult> {
  const source = detectSource(rawUrl);
  const { stdout } = await execFileAsync(
    ytdlpPath,
    ['--js-runtimes', 'node', '-j', '--no-playlist', '--no-warnings', '-f', 'bestaudio/best', rawUrl],
    { timeout: 20000, maxBuffer: 5 * 1024 * 1024 }
  );

  const info = JSON.parse(stdout) as YtDlpEntry;
  if (!info.url) {
    throw new Error('Nenhum fluxo de áudio reproduzível encontrado para esta URL.');
  }

  const thumb =
    info.thumbnail ||
    info.thumbnails?.[info.thumbnails.length - 1]?.url ||
    null;

  return {
    playable: true,
    source,
    storageKind: 'external_reference',
    title: info.title || (source === 'soundcloud' ? 'Faixa SoundCloud' : 'Vídeo do YouTube'),
    artist: info.channel || info.uploader || (source === 'soundcloud' ? 'SoundCloud' : 'YouTube'),
    coverUrl: thumb,
    durationMs:
      typeof info.duration === 'number' && info.duration > 0
        ? Math.round(info.duration * 1000)
        : null,
    externalUrl: rawUrl,
    streamUrl: info.url,
    complianceNote: null,
  };
}

/**
 * Searches YouTube from the bot's local yt-dlp installation (residential IP).
 */
export async function searchYoutubeWithLocalYtdlp(
  ytdlpPath: string,
  query: string,
  limit = 6
): Promise<ProviderSearchResult[]> {
  const { stdout } = await execFileAsync(
    ytdlpPath,
    [
      '--js-runtimes',
      'node',
      '--flat-playlist',
      '--dump-single-json',
      '--no-warnings',
      '--skip-download',
      `ytsearch${limit}:${query}`,
    ],
    { timeout: 15000, maxBuffer: 5 * 1024 * 1024 }
  );

  const parsed = JSON.parse(stdout) as { entries?: YtDlpEntry[] };
  return (parsed.entries ?? [])
    .filter((e) => e.id || e.url || e.webpage_url)
    .map((e) => {
      const videoUrl =
        e.webpage_url ||
        (e.url?.startsWith('http')
          ? e.url
          : `https://www.youtube.com/watch?v=${e.id}`);
      const thumb =
        e.thumbnail ||
        e.thumbnails?.[e.thumbnails.length - 1]?.url ||
        (e.id ? `https://i.ytimg.com/vi/${e.id}/hqdefault.jpg` : null);
      return {
        externalId: e.id || videoUrl,
        title: e.title || 'Vídeo do YouTube',
        artist: e.channel || e.uploader || 'YouTube',
        coverUrl: thumb,
        durationMs:
          typeof e.duration === 'number' && e.duration > 0
            ? Math.round(e.duration * 1000)
            : null,
        source: 'youtube',
        storageKind: 'external_reference',
        externalUrl: videoUrl,
        playable: true,
        complianceNote: null,
      };
    });
}
