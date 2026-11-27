import type { ProviderResolveResult, ProviderSearchResult } from '@music-discord/shared';
import type { MusicProvider } from './types.js';

interface AudiusTrack {
  id: string;
  title: string;
  duration?: number;
  permalink?: string;
  artwork?: { '150x150'?: string; '480x480'?: string } | null;
  user?: { name?: string; handle?: string };
}

export class AudiusProvider implements MusicProvider {
  readonly id = 'audius' as const;
  readonly label = 'Audius (Catálogo Aberto)';
  readonly supportsSearch = true;
  readonly supportsDirectPlayback = true;

  private readonly baseUrl = 'https://api.audius.co/v1';

  canHandleUrl(rawUrl: string): boolean {
    try {
      const parsed = new URL(rawUrl);
      return parsed.hostname === 'audius.co' || parsed.hostname.endsWith('.audius.co');
    } catch {
      return false;
    }
  }

  async search(query: string, limit = 8): Promise<ProviderSearchResult[]> {
    const url = new URL(`${this.baseUrl}/tracks/search`);
    url.searchParams.set('query', query);
    url.searchParams.set('app_name', 'music-discord');

    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) {
      throw new Error(`Audius API respondeu com status ${res.status}`);
    }

    const json = (await res.json()) as { data?: AudiusTrack[] };
    const tracks = (json.data ?? []).slice(0, limit);

    return tracks.map((t) => ({
      externalId: t.id,
      title: t.title,
      artist: t.user?.name || t.user?.handle || 'Artista Audius',
      coverUrl: t.artwork?.['480x480'] || t.artwork?.['150x150'] || null,
      durationMs: typeof t.duration === 'number' && t.duration > 0 ? Math.round(t.duration * 1000) : null,
      source: 'audius',
      storageKind: 'external_reference',
      externalUrl: t.permalink ? `https://audius.co${t.permalink}` : `https://audius.co/tracks/${t.id}`,
      streamUrl: `${this.baseUrl}/tracks/${encodeURIComponent(t.id)}/stream?app_name=music-discord`,
      playable: true,
      complianceNote: 'Áudio transmitido via API pública oficial da Audius.',
    }));
  }

  async resolveUrl(rawUrl: string): Promise<ProviderResolveResult> {
    const resolveEndpoint = new URL(`${this.baseUrl}/resolve`);
    resolveEndpoint.searchParams.set('url', rawUrl);
    resolveEndpoint.searchParams.set('app_name', 'music-discord');

    const res = await fetch(resolveEndpoint, {
      redirect: 'follow',
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      throw new Error('Não foi possível resolver este link na API da Audius.');
    }
    const json = (await res.json()) as { data?: AudiusTrack };
    const track = json.data;
    if (!track?.id) {
      throw new Error('Link Audius não corresponde a uma faixa reproduzível.');
    }

    return {
      playable: true,
      source: 'audius',
      storageKind: 'external_reference',
      title: track.title,
      artist: track.user?.name || track.user?.handle || 'Artista Audius',
      coverUrl: track.artwork?.['480x480'] || track.artwork?.['150x150'] || null,
      durationMs:
        typeof track.duration === 'number' && track.duration > 0
          ? Math.round(track.duration * 1000)
          : null,
      externalUrl: rawUrl,
      streamUrl: `${this.baseUrl}/tracks/${encodeURIComponent(track.id)}/stream?app_name=music-discord`,
      complianceNote: 'Áudio transmitido via API pública oficial da Audius.',
    };
  }
}
