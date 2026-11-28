import type { MusicSource, ProviderResolveResult, ProviderSearchResult } from '@music-discord/shared';
import type { ApiConfig } from '../config.js';
import { AudiusProvider } from './audiusProvider.js';
import { DirectUrlProvider } from './directUrlProvider.js';
import { SoundCloudProvider } from './soundcloudProvider.js';
import { SpotifyProvider } from './spotifyProvider.js';
import type { MusicProvider } from './types.js';
import { YouTubeProvider } from './youtubeProvider.js';

export class ProviderRegistry {
  private readonly providers: MusicProvider[];

  constructor(config: ApiConfig) {
    const ytdlpOptions = {
      cookiesPath: config.ytdlpCookiesPath,
      cookiesB64: config.ytdlpCookiesB64,
    };
    this.providers = [
      new YouTubeProvider(config.youtubeApiKey, config.ytdlpPath, ytdlpOptions),
      new AudiusProvider(),
      new SoundCloudProvider(config.soundcloudClientId, config.ytdlpPath, ytdlpOptions),
      new SpotifyProvider(config.spotifyClientId, config.spotifyClientSecret),
      new DirectUrlProvider(),
    ];
  }

  listCapabilities() {
    return this.providers.map((p) => ({
      id: p.id,
      label: p.label,
      supportsSearch: p.supportsSearch,
      supportsDirectPlayback: p.supportsDirectPlayback,
    }));
  }

  canHandleExternalWebpage(url: string): boolean {
    return this.providers.some((p) => p.id !== 'direct_url' && p.canHandleUrl(url));
  }

  isYtdlpManagedUrl(url: string): boolean {
    return this.providers.some(
      (p) => (p.id === 'youtube' || p.id === 'soundcloud') && p.canHandleUrl(url)
    );
  }

  async resolveUrl(rawUrl: string): Promise<ProviderResolveResult> {
    for (const provider of this.providers) {
      if (provider.canHandleUrl(rawUrl)) {
        return provider.resolveUrl(rawUrl);
      }
    }
    throw new Error(
      'Link não reconhecido ou fonte não suportada. Use links do YouTube, SoundCloud, Audius, Spotify (referência) ou URL direta de áudio (.mp3, .ogg, .wav, .flac, .m4a).'
    );
  }

  async search(query: string, sourceFilter?: MusicSource | 'all' | 'open'): Promise<{
    results: ProviderSearchResult[];
    warnings: string[];
  }> {
    const targets =
      sourceFilter === 'open'
        ? this.providers.filter(
            (p) => (p.id === 'audius' || p.id === 'soundcloud') && p.supportsSearch
          )
        : sourceFilter && sourceFilter !== 'all'
          ? this.providers.filter((p) => p.id === sourceFilter && p.supportsSearch)
          : this.providers.filter((p) => p.supportsSearch);

    const warnings: string[] = [];
    const settled = await Promise.allSettled(targets.map((p) => p.search(query, 6)));
    const results: ProviderSearchResult[] = [];

    settled.forEach((outcome, index) => {
      const provider = targets[index];
      if (outcome.status === 'fulfilled') {
        results.push(...outcome.value);
      } else {
        warnings.push(`${provider.label}: ${outcome.reason?.message ?? 'falha na pesquisa'}`);
      }
    });

    return { results, warnings };
  }
}
