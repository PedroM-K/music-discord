import type { MusicSource, ProviderResolveResult, ProviderSearchResult } from '@music-discord/shared';

export interface MusicProvider {
  readonly id: MusicSource;
  readonly label: string;
  readonly supportsSearch: boolean;
  readonly supportsDirectPlayback: boolean;

  canHandleUrl(url: string): boolean;
  search(query: string, limit?: number): Promise<ProviderSearchResult[]>;
  resolveUrl(url: string): Promise<ProviderResolveResult>;
}
