import type { ProviderResolveResult, ProviderSearchResult } from '@music-discord/shared';
import type { MusicProvider } from './types.js';

const SOUNDCLOUD_NOTE =
  'Configure SOUNDCLOUD_CLIENT_ID no servidor para habilitar pesquisa e reprodução direta autorizada via API v2 do SoundCloud.';

export class SoundCloudProvider implements MusicProvider {
  readonly id = 'soundcloud' as const;
  readonly label = 'SoundCloud';
  readonly supportsSearch: boolean;
  readonly supportsDirectPlayback: boolean;

  private readonly clientId: string;

  constructor(clientId: string) {
    this.clientId = clientId;
    this.supportsSearch = Boolean(clientId);
    this.supportsDirectPlayback = Boolean(clientId);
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
    if (!this.clientId) return [];

    const url = new URL('https://api-v2.soundcloud.com/search/tracks');
    url.searchParams.set('q', query);
    url.searchParams.set('client_id', this.clientId);
    url.searchParams.set('limit', String(limit));

    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return [];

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
      complianceNote: 'Resolvido via SoundCloud API v2.',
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

    if (!this.clientId) {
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
        alternatives: [
          'Preencha SOUNDCLOUD_CLIENT_ID no .env para resolver streams SoundCloud autorizados.',
          'Envie um arquivo próprio ou use uma fonte aberta como Audius.',
        ],
      };
    }

    const resolveUrl = new URL('https://api-v2.soundcloud.com/resolve');
    resolveUrl.searchParams.set('url', rawUrl);
    resolveUrl.searchParams.set('client_id', this.clientId);

    const res = await fetch(resolveUrl, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) {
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
        complianceNote: 'Não foi possível resolver esta faixa na API do SoundCloud.',
      };
    }

    const track = (await res.json()) as {
      title?: string;
      duration?: number;
      artwork_url?: string | null;
      user?: { username?: string };
      media?: {
        transcodings?: Array<{
          url: string;
          format?: { protocol?: string; mime_type?: string };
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

    return {
      playable: Boolean(streamUrl),
      source: 'soundcloud',
      storageKind: 'external_reference',
      title: track.title || title,
      artist: track.user?.username || artist,
      coverUrl: track.artwork_url ? track.artwork_url.replace('-large.', '-t500x500.') : coverUrl,
      durationMs: track.duration ?? null,
      externalUrl: rawUrl,
      streamUrl,
      complianceNote: streamUrl
        ? 'Stream resolvido via SoundCloud API v2.'
        : 'Esta faixa do SoundCloud possui restrição de reprodução ou não disponibiliza stream compatível.',
    };
  }
}
