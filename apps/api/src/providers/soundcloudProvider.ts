import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { ProviderResolveResult, ProviderSearchResult } from '@music-discord/shared';
import type { MusicProvider } from './types.js';
import { buildYtdlpArgs, type YtdlpOptions } from './ytdlpHelper.js';

const execFileAsync = promisify(execFile);

const SOUNDCLOUD_NOTE =
  'Configure SOUNDCLOUD_CLIENT_ID ou YTDLP_PATH no servidor para habilitar pesquisa e reprodução direta autorizada do SoundCloud.';

export class SoundCloudProvider implements MusicProvider {
  readonly id = 'soundcloud' as const;
  readonly label = 'SoundCloud';
  readonly supportsSearch: boolean;
  readonly supportsDirectPlayback: boolean;

  private readonly clientId: string;
  private readonly ytdlpPath: string;
  private readonly ytdlpOptions?: YtdlpOptions;

  constructor(clientId: string, ytdlpPath = '', ytdlpOptions?: YtdlpOptions) {
    this.clientId = clientId;
    this.ytdlpPath = ytdlpPath;
    this.ytdlpOptions = ytdlpOptions;
    this.supportsSearch = Boolean(clientId || ytdlpPath);
    this.supportsDirectPlayback = Boolean(clientId || ytdlpPath);
  }

  canHandleUrl(rawUrl: string): boolean {
    try {
      const parsed = new URL(rawUrl);
      return (
        parsed.hostname === 'soundcloud.com' ||
        parsed.hostname === 'www.soundcloud.com' ||
        parsed.hostname === 'on.soundcloud.com'
      );
    } catch {
      return false;
    }
  }

  async search(query: string, limit = 6): Promise<ProviderSearchResult[]> {
    if (this.clientId) {
      const url = new URL('https://api-v2.soundcloud.com/search/tracks');
      url.searchParams.set('q', query);
      url.searchParams.set('client_id', this.clientId);
      url.searchParams.set('limit', String(limit));

      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (res.ok) {
        const data = (await res.json()) as {
          collection?: Array<{
            id: number;
            title: string;
            duration?: number;
            permalink_url: string;
            artwork_url?: string | null;
            user?: { username?: string };
          }>;
        };

        return (data.collection ?? []).map((t) => ({
          externalId: String(t.id),
          title: t.title,
          artist: t.user?.username || 'SoundCloud',
          coverUrl: t.artwork_url ? t.artwork_url.replace('-large.', '-t500x500.') : null,
          durationMs: t.duration ?? null,
          source: 'soundcloud',
          storageKind: 'external_reference',
          externalUrl: t.permalink_url,
          playable: true,
          complianceNote: null,
        }));
      }
    }

    if (!this.ytdlpPath) return [];

    const { stdout } = await execFileAsync(
      this.ytdlpPath,
      buildYtdlpArgs(
        [
          '--flat-playlist',
          '--dump-single-json',
          '--no-warnings',
          '--skip-download',
          `scsearch${limit}:${query}`,
        ],
        this.ytdlpOptions
      ),
      { timeout: 15000, maxBuffer: 5 * 1024 * 1024 }
    );

    const parsed = JSON.parse(stdout) as {
      entries?: Array<{
        id?: string;
        url?: string;
        webpage_url?: string;
        title?: string;
        uploader?: string;
        duration?: number;
        thumbnail?: string;
      }>;
    };

    return (parsed.entries ?? [])
      .filter((e) => e.webpage_url || e.url)
      .map((e) => ({
        externalId: String(e.id || e.webpage_url || e.url),
        title: e.title || 'Faixa SoundCloud',
        artist: e.uploader || 'SoundCloud',
        coverUrl: e.thumbnail ?? null,
        durationMs:
          typeof e.duration === 'number' && e.duration > 0 ? Math.round(e.duration * 1000) : null,
        source: 'soundcloud',
        storageKind: 'external_reference',
        externalUrl: e.webpage_url || e.url!,
        playable: true,
        complianceNote: null,
      }));
  }

  async resolveUrl(rawUrl: string): Promise<ProviderResolveResult> {
    let title = 'Faixa SoundCloud';
    let artist = 'SoundCloud';
    let coverUrl: string | null = null;

    try {
      const oembed = new URL('https://soundcloud.com/oembed');
      oembed.searchParams.set('format', 'json');
      oembed.searchParams.set('url', rawUrl);
      const res = await fetch(oembed, { signal: AbortSignal.timeout(6000) });
      if (res.ok) {
        const meta = (await res.json()) as {
          title?: string;
          author_name?: string;
          thumbnail_url?: string;
        };
        title = meta.title || title;
        artist = meta.author_name || artist;
        coverUrl = meta.thumbnail_url ?? null;
      }
    } catch {
      // ignore oEmbed failure
    }

    if (this.clientId) {
      const resolveEndpoint = new URL('https://api-v2.soundcloud.com/resolve');
      resolveEndpoint.searchParams.set('url', rawUrl);
      resolveEndpoint.searchParams.set('client_id', this.clientId);

      const res = await fetch(resolveEndpoint, { signal: AbortSignal.timeout(8000) });
      if (res.ok) {
        const track = (await res.json()) as {
          title?: string;
          duration?: number;
          artwork_url?: string | null;
          user?: { username?: string };
          media?: {
            transcodings?: Array<{
              url: string;
              format?: { protocol?: string };
            }>;
          };
        };

        const progressive = track.media?.transcodings?.find(
          (t) => t.format?.protocol === 'progressive'
        );
        const transcoding = progressive ?? track.media?.transcodings?.[0];

        let streamUrl: string | null = null;
        if (transcoding?.url) {
          const streamEndpoint = new URL(transcoding.url);
          streamEndpoint.searchParams.set('client_id', this.clientId);
          const streamRes = await fetch(streamEndpoint, { signal: AbortSignal.timeout(8000) });
          if (streamRes.ok) {
            const streamJson = (await streamRes.json()) as { url?: string };
            streamUrl = streamJson.url ?? null;
          }
        }

        if (streamUrl) {
          return {
            playable: true,
            source: 'soundcloud',
            storageKind: 'external_reference',
            title: track.title || title,
            artist: track.user?.username || artist,
            coverUrl: track.artwork_url
              ? track.artwork_url.replace('-large.', '-t500x500.')
              : coverUrl,
            durationMs: track.duration ?? null,
            externalUrl: rawUrl,
            streamUrl,
            complianceNote: null,
          };
        }
      }
    }

    if (this.ytdlpPath) {
      try {
        const { stdout } = await execFileAsync(
          this.ytdlpPath,
          buildYtdlpArgs(
            ['-j', '--no-playlist', '--no-warnings', '-f', 'bestaudio/best', rawUrl],
            this.ytdlpOptions
          ),
          { timeout: 15000, maxBuffer: 5 * 1024 * 1024 }
        );
        const info = JSON.parse(stdout) as {
          title?: string;
          uploader?: string;
          thumbnail?: string;
          duration?: number;
          url?: string;
        };
        if (info.url) {
          return {
            playable: true,
            source: 'soundcloud',
            storageKind: 'external_reference',
            title: info.title || title,
            artist: info.uploader || artist,
            coverUrl: info.thumbnail || coverUrl,
            durationMs:
              typeof info.duration === 'number' && info.duration > 0
                ? Math.round(info.duration * 1000)
                : null,
            externalUrl: rawUrl,
            streamUrl: info.url,
            complianceNote: null,
          };
        }
      } catch {
        // fall through
      }
    }

    return {
      playable: false,
      source: 'soundcloud',
      storageKind: 'external_reference',
      title,
      artist,
      coverUrl,
      durationMs: null,
      externalUrl: rawUrl,
      streamUrl: null,
      complianceNote: SOUNDCLOUD_NOTE,
    };
  }
}
