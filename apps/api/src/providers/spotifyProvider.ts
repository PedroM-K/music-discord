import type { ProviderResolveResult, ProviderSearchResult } from '@music-discord/shared';
import type { MusicProvider } from './types.js';

const SPOTIFY_COMPLIANCE_NOTE =
  'O Spotify utiliza proteção DRM e não autoriza a extração ou transmissão direta de áudio em bots do Discord. Salve como referência na biblioteca ou utilize um arquivo enviado / fonte compatível (Audius, URL direta).';

const SPOTIFY_ALTERNATIVES = [
  'Envie o arquivo de áudio próprio (MP3, WAV, OGG, FLAC, M4A) na aba Biblioteca / Adicionar.',
  'Pesquise a faixa em uma fonte de catálogo aberto compatível (ex.: Audius) ou cole uma URL direta de áudio autorizada.',
];

interface SpotifyTokenCache {
  token: string;
  expiresAt: number;
}

export class SpotifyProvider implements MusicProvider {
  readonly id = 'spotify' as const;
  readonly label = 'Spotify (Somente Metadados / Referência)';
  readonly supportsSearch = true;
  readonly supportsDirectPlayback = false;

  private readonly clientId: string;
  private readonly clientSecret: string;
  private tokenCache: SpotifyTokenCache | null = null;

  constructor(clientId: string, clientSecret: string) {
    this.clientId = clientId;
    this.clientSecret = clientSecret;
  }

  canHandleUrl(rawUrl: string): boolean {
    try {
      const parsed = new URL(rawUrl);
      return parsed.hostname === 'open.spotify.com' || parsed.hostname === 'spotify.link';
    } catch {
      return false;
    }
  }

  private async getAccessToken(): Promise<string | null> {
    if (!this.clientId || !this.clientSecret) return null;
    if (this.tokenCache && Date.now() < this.tokenCache.expiresAt - 15000) {
      return this.tokenCache.token;
    }

    const creds = Buffer.from(`${this.clientId}:${this.clientSecret}`).toString('base64');
    const res = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${creds}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) return null;
    const data = (await res.json()) as { access_token: string; expires_in: number };
    this.tokenCache = {
      token: data.access_token,
      expiresAt: Date.now() + data.expires_in * 1000,
    };
    return data.access_token;
  }

  async search(query: string, limit = 6): Promise<ProviderSearchResult[]> {
    const token = await this.getAccessToken();
    if (!token) {
      return [];
    }

    const url = new URL('https://api.spotify.com/v1/search');
    url.searchParams.set('q', query);
    url.searchParams.set('type', 'track');
    url.searchParams.set('limit', String(limit));

    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];

    const data = (await res.json()) as {
      tracks?: {
        items: Array<{
          id: string;
          name: string;
          duration_ms: number;
          external_urls?: { spotify?: string };
          artists?: Array<{ name: string }>;
          album?: { images?: Array<{ url: string }> };
        }>;
      };
    };

    return (data.tracks?.items ?? []).map((item) => ({
      externalId: item.id,
      title: item.name,
      artist: item.artists?.map((a) => a.name).join(', ') || 'Artista Spotify',
      coverUrl: item.album?.images?.[0]?.url ?? null,
      durationMs: item.duration_ms ?? null,
      source: 'spotify',
      storageKind: 'external_reference',
      externalUrl: item.external_urls?.spotify ?? `https://open.spotify.com/track/${item.id}`,
      playable: false,
      complianceNote: SPOTIFY_COMPLIANCE_NOTE,
    }));
  }

  async resolveUrl(rawUrl: string): Promise<ProviderResolveResult> {
    const parsed = new URL(rawUrl);
    const match = parsed.pathname.match(/\/track\/([a-zA-Z0-9]+)/);
    const token = await this.getAccessToken();

    if (match && token) {
      const res = await fetch(`https://api.spotify.com/v1/tracks/${match[1]}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        const track = (await res.json()) as {
          name: string;
          duration_ms: number;
          artists?: Array<{ name: string }>;
          album?: { images?: Array<{ url: string }> };
        };
        return {
          playable: false,
          source: 'spotify',
          storageKind: 'external_reference',
          title: track.name,
          artist: track.artists?.map((a) => a.name).join(', ') || 'Spotify',
          coverUrl: track.album?.images?.[0]?.url ?? null,
          durationMs: track.duration_ms ?? null,
          externalUrl: rawUrl,
          streamUrl: null,
          complianceNote: SPOTIFY_COMPLIANCE_NOTE,
          alternatives: SPOTIFY_ALTERNATIVES,
        };
      }
    }

    // Fallback to Spotify public oEmbed + OpenGraph artist extraction (works without API keys)
    const oembedUrl = new URL('https://open.spotify.com/oembed');
    oembedUrl.searchParams.set('url', rawUrl);
    const res = await fetch(oembedUrl, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) {
      throw new Error('Não foi possível obter os metadados deste link do Spotify.');
    }
    const oembed = (await res.json()) as {
      title?: string;
      thumbnail_url?: string;
      provider_name?: string;
    };

    let artist = 'Spotify (Referência)';
    try {
      const pageRes = await fetch(rawUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(5000),
      });
      if (pageRes.ok) {
        const html = await pageRes.text();
        const descMatch = html.match(/property="og:description"\s+content="([^"]+)"/i);
        if (descMatch?.[1]) {
          const parts = descMatch[1].split('·').map((s) => s.trim());
          if (parts[0] && !parts[0].toLowerCase().includes('listen to')) {
            artist = parts[0];
          }
        }
      }
    } catch {
      // ignore metadata scrape fallback
    }

    return {
      playable: false,
      source: 'spotify',
      storageKind: 'external_reference',
      title: oembed.title || 'Faixa do Spotify',
      artist,
      coverUrl: oembed.thumbnail_url ?? null,
      durationMs: null,
      externalUrl: rawUrl,
      streamUrl: null,
      complianceNote: SPOTIFY_COMPLIANCE_NOTE,
      alternatives: SPOTIFY_ALTERNATIVES,
    };
  }
}
