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
    this.providers = [
      new AudiusProvider(),
      new SpotifyProvider(config.spotifyClientId, config.spotifyClientSecret),
      new YouTubeProvider(config.youtubeApiKey, config.ytdlpPath),
      new SoundCloudProvider(config.soundcloudClientId),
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

  async resolveUrl(rawUrl: string): Promise<ProviderResolveResult> {
    for (const provider of this.providers) {
      if (provider.canHandleUrl(rawUrl)) {
        return provider.resolveUrl(rawUrl);
      }
    }
    throw new Error(
      'Link não reconhecido ou fonte não suportada. Use links do Audius, SoundCloud, YouTube, Spotify (referência) ou URL direta de arquivo de áudio (.mp3, .ogg, .wav, .flac, .m4a).'
    );
  }

  async search(query: string, sourceFilter?: MusicSource | 'all'): Promise<{
    results: ProviderSearchResult[];
    warnings: string[];
  }> {
    const targets =
      sourceFilter && sourceFilter !== 'all'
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
