import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { MusicSource, ProviderResolveResult, ProviderSearchResult } from '@music-discord/shared';
import type { MusicProvider } from './types.js';
import { buildYtdlpArgs, type YtdlpOptions } from './ytdlpHelper.js';

const execFileAsync = promisify(execFile);

const YOUTUBE_LIMITATION_NOTE =
  'A reprodução direta do YouTube/YouTube Music depende da configuração opcional de YTDLP_PATH pelo administrador e está sujeita aos Termos de Uso e bloqueios anti-bot de IPs de datacenter. Nunca burle DRM ou autenticação.';

interface YtDlpSearchEntry {
  id?: string;
  url?: string;
  webpage_url?: string;
  title?: string;
  uploader?: string;
  channel?: string;
  duration?: number;
  thumbnail?: string;
  thumbnails?: Array<{ url?: string }>;
}

export class YouTubeProvider implements MusicProvider {
  readonly id = 'youtube' as const;
  readonly label = 'YouTube / YouTube Music';
  readonly supportsSearch: boolean;
  readonly supportsDirectPlayback: boolean;

  private readonly apiKey: string;
  private readonly ytdlpPath: string;
  private readonly ytdlpOptions?: YtdlpOptions;

  constructor(apiKey: string, ytdlpPath: string, ytdlpOptions?: YtdlpOptions) {
    this.apiKey = apiKey;
    this.ytdlpPath = ytdlpPath;
    this.ytdlpOptions = ytdlpOptions;
    this.supportsSearch = Boolean(apiKey || ytdlpPath);
    this.supportsDirectPlayback = Boolean(ytdlpPath);
  }

  canHandleUrl(rawUrl: string): boolean {
    try {
      const parsed = new URL(rawUrl);
      return (
        parsed.hostname === 'youtube.com' ||
        parsed.hostname === 'www.youtube.com' ||
        parsed.hostname === 'm.youtube.com' ||
        parsed.hostname === 'music.youtube.com' ||
        parsed.hostname === 'youtu.be'
      );
    } catch {
      return false;
    }
  }

  private detectSource(rawUrl: string): MusicSource {
    try {
      const parsed = new URL(rawUrl);
      return parsed.hostname === 'music.youtube.com' ? 'youtube_music' : 'youtube';
    } catch {
      return 'youtube';
    }
  }

  async search(query: string, limit = 6): Promise<ProviderSearchResult[]> {
    if (this.apiKey) {
      const url = new URL('https://www.googleapis.com/youtube/v3/search');
      url.searchParams.set('part', 'snippet');
      url.searchParams.set('type', 'video');
      url.searchParams.set('maxResults', String(limit));
      url.searchParams.set('q', query);
      url.searchParams.set('key', this.apiKey);

      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (res.ok) {
        const data = (await res.json()) as {
          items?: Array<{
            id: { videoId?: string };
            snippet: {
              title: string;
              channelTitle: string;
              thumbnails?: { high?: { url: string }; medium?: { url: string } };
            };
          }>;
        };

        return (data.items ?? [])
          .filter((i) => i.id.videoId)
          .map((item) => ({
            externalId: item.id.videoId!,
            title: item.snippet.title,
            artist: item.snippet.channelTitle,
            coverUrl:
              item.snippet.thumbnails?.high?.url || item.snippet.thumbnails?.medium?.url || null,
            durationMs: null,
            source: 'youtube',
            storageKind: 'external_reference',
            externalUrl: `https://www.youtube.com/watch?v=${item.id.videoId}`,
            playable: Boolean(this.ytdlpPath),
            complianceNote: this.ytdlpPath ? null : YOUTUBE_LIMITATION_NOTE,
          }));
      }
    }

    if (!this.ytdlpPath) {
      return [];
    }

    const { stdout } = await execFileAsync(
      this.ytdlpPath,
      buildYtdlpArgs(
        [
          '--flat-playlist',
          '--dump-single-json',
          '--no-warnings',
          '--skip-download',
          `ytsearch${limit}:${query}`,
        ],
        this.ytdlpOptions
      ),
      { timeout: 15000, maxBuffer: 5 * 1024 * 1024 }
    );

    const parsed = JSON.parse(stdout) as { entries?: YtDlpSearchEntry[] };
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

  async resolveUrl(rawUrl: string): Promise<ProviderResolveResult> {
    const source = this.detectSource(rawUrl);

    let title = 'Vídeo do YouTube';
    let artist = 'YouTube';
    let coverUrl: string | null = null;
    try {
      const oembedUrl = new URL('https://www.youtube.com/oembed');
      oembedUrl.searchParams.set('url', rawUrl);
      oembedUrl.searchParams.set('format', 'json');
      const res = await fetch(oembedUrl, { signal: AbortSignal.timeout(6000) });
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

    if (this.ytdlpPath) {
      try {
        const { stdout } = await execFileAsync(
          this.ytdlpPath,
          buildYtdlpArgs(
            ['-j', '--no-playlist', '--no-warnings', '-f', 'bestaudio/best', rawUrl],
            this.ytdlpOptions
          ),
          { timeout: 20000, maxBuffer: 5 * 1024 * 1024 }
        );
        const info = JSON.parse(stdout) as {
          title?: string;
          uploader?: string;
          channel?: string;
          thumbnail?: string;
          duration?: number;
          url?: string;
        };
        if (info.url) {
          return {
            playable: true,
            source,
            storageKind: 'external_reference',
            title: info.title || title,
            artist: info.channel || info.uploader || artist,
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
      } catch (err) {
        const detail = err instanceof Error ? err.message : 'Falha na resolução externa.';
        return {
          playable: false,
          source,
          storageKind: 'external_reference',
          title,
          artist,
          coverUrl,
          durationMs: null,
          externalUrl: rawUrl,
          streamUrl: null,
          complianceNote: `Não foi possível obter fluxo de áudio permitido (${detail}). ${YOUTUBE_LIMITATION_NOTE}`,
          alternatives: [
            'Envie um arquivo de áudio próprio (MP3, WAV, OGG, FLAC, M4A).',
            'Use uma fonte com API aberta compatível (Audius ou URL direta).',
          ],
        };
      }
    }

    return {
      playable: false,
      source,
      storageKind: 'external_reference',
      title,
      artist,
      coverUrl,
      durationMs: null,
      externalUrl: rawUrl,
      streamUrl: null,
      complianceNote: YOUTUBE_LIMITATION_NOTE,
      alternatives: [
        'Salve como referência na biblioteca ou envie um arquivo de áudio próprio.',
        'Pesquise faixas compatíveis na fonte Audius ou informe uma URL direta de áudio.',
      ],
    };
  }
}
