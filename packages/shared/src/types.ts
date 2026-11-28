export type MusicSource =
  | 'upload'
  | 'direct_url'
  | 'audius'
  | 'soundcloud'
  | 'youtube'
  | 'youtube_music'
  | 'spotify';

export type StorageKind = 'stored_file' | 'external_reference';

export type RepeatMode = 'off' | 'track' | 'queue';

export type AudioFilter = 'off' | 'bassboost' | 'nightcore' | 'vaporwave' | '8d' | 'karaoke';

export type PlaybackStatus = 'idle' | 'playing' | 'paused' | 'buffering' | 'stopped';

export interface ClipRange {
  startMs: number | null;
  endMs: number | null;
}

export interface LibraryTrack {
  id: string;
  guildId: string;
  title: string;
  artist: string;
  coverUrl: string | null;
  durationMs: number | null;
  source: MusicSource;
  storageKind: StorageKind;
  externalUrl: string | null;
  storagePath: string | null;
  mimeType: string | null;
  fileSizeBytes: number | null;
  playable: boolean;
  complianceNote: string | null;
  defaultStartMs: number | null;
  defaultEndMs: number | null;
  isFavorite: boolean;
  addedByUserId: string;
  createdAt: string;
  updatedAt: string;
  playlistIds?: string[];
}

export interface QueueItem {
  id: string;
  guildId: string;
  trackId: string | null;
  title: string;
  artist: string;
  coverUrl: string | null;
  durationMs: number | null;
  source: MusicSource;
  storageKind: StorageKind;
  sourceUrl: string | null;
  storagePath: string | null;
  startMs: number | null;
  endMs: number | null;
  position: number;
  requestedByUserId: string;
  requestedByName: string;
  createdAt: string;
}

export interface PlaylistTrack {
  id: string;
  playlistId: string;
  trackId: string;
  position: number;
  startMs: number | null;
  endMs: number | null;
  track: LibraryTrack;
}

export interface Playlist {
  id: string;
  guildId: string;
  name: string;
  description: string | null;
  repeatMode: RepeatMode;
  shuffle: boolean;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
  tracks: PlaylistTrack[];
}

export interface GuildSettings {
  guildId: string;
  guildName: string;
  volume: number; // 0..150
  repeatMode: RepeatMode;
  shuffle: boolean;
  autoplay: boolean;
  audioFilter: AudioFilter;
  stay247: boolean;
  inactivityTimeoutMs: number;
  recoverQueueOnRestart: boolean;
  updatedAt: string;
}

export interface PlaybackHistoryEntry {
  id: string;
  guildId: string;
  track: Omit<QueueItem, 'id' | 'position' | 'createdAt'>;
  playedAt: string;
}

export interface VoiceChannelSummary {
  id: string;
  name: string;
  memberCount: number;
}

export interface GuildRuntimeState {
  guildId: string;
  guildName: string;
  botOnline: boolean;
  connectedVoiceChannelId: string | null;
  connectedVoiceChannelName: string | null;
  availableVoiceChannels: VoiceChannelSummary[];
  status: PlaybackStatus;
  currentTrack: QueueItem | null;
  positionMs: number;
  volume: number;
  repeatMode: RepeatMode;
  shuffle: boolean;
  autoplay: boolean;
  audioFilter: AudioFilter;
  stay247: boolean;
  queue: QueueItem[];
  canGoPrevious: boolean;
  uptimeMs: number;
  revision: number;
  lastError: string | null;
  updatedAt: string;
}

export interface AuthorizedGuild {
  id: string;
  name: string;
  iconUrl: string | null;
  canManageBot: boolean;
  botPresent: boolean;
}

export interface UserSession {
  userId: string;
  username: string;
  globalName: string | null;
  avatarUrl: string | null;
  guilds: AuthorizedGuild[];
}

export interface ProviderSearchResult {
  externalId: string;
  title: string;
  artist: string;
  coverUrl: string | null;
  durationMs: number | null;
  source: MusicSource;
  storageKind: StorageKind;
  externalUrl: string;
  playable: boolean;
  complianceNote: string | null;
  streamUrl?: string | null;
}

export interface ProviderResolveResult {
  playable: boolean;
  source: MusicSource;
  storageKind: StorageKind;
  title: string;
  artist: string;
  coverUrl: string | null;
  durationMs: number | null;
  externalUrl: string;
  streamUrl: string | null;
  complianceNote: string | null;
  alternatives?: string[];
}

export type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

export type BotCommand =
  | {
      requestId: string;
      guildId: string;
      type: 'join';
      voiceChannelId: string;
      requestedByUserId: string;
      requestedByName: string;
    }
  | {
      requestId: string;
      guildId: string;
      type: 'leave';
    }
  | {
      requestId: string;
      guildId: string;
      type: 'play_now' | 'play_queue_item';
      queueItemId?: string;
    }
  | {
      requestId: string;
      guildId: string;
      type: 'pause';
    }
  | {
      requestId: string;
      guildId: string;
      type: 'resume';
    }
  | {
      requestId: string;
      guildId: string;
      type: 'skip';
    }
  | {
      requestId: string;
      guildId: string;
      type: 'previous';
    }
  | {
      requestId: string;
      guildId: string;
      type: 'stop';
    }
  | {
      requestId: string;
      guildId: string;
      type: 'seek';
      positionMs: number;
    }
  | {
      requestId: string;
      guildId: string;
      type: 'set_volume';
      volume: number;
      gradual?: boolean;
    }
  | {
      requestId: string;
      guildId: string;
      type: 'set_filter';
      filter: AudioFilter;
    }
  | {
      requestId: string;
      guildId: string;
      type: 'sync_state';
    };

export interface LyricsResult {
  found: boolean;
  title: string;
  artist: string;
  plainLyrics: string | null;
  syncedLyrics: string | null;
  source: string;
}

export type WsBotInboundMessage =
  | {
      type: 'bot:hello';
      uptimeMs: number;
      guildIds: string[];
      supportsLocalYtdlp?: boolean;
    }
  | {
      type: 'bot:heartbeat';
      uptimeMs: number;
    }
  | {
      type: 'bot:guild_state';
      state: Omit<
        GuildRuntimeState,
        'queue' | 'volume' | 'repeatMode' | 'shuffle' | 'autoplay' | 'audioFilter' | 'stay247'
      > & {
        guildName?: string;
      };
    }
  | {
      type: 'bot:track_finished';
      guildId: string;
      finishedQueueItemId: string;
      reason: 'ended' | 'segment_ended' | 'error' | 'skipped';
      errorMessage?: string;
    }
  | {
      type: 'bot:command_ack';
      requestId: string;
      guildId: string;
      ok: boolean;
      error?: string;
    }
  | {
      type: 'bot:resolve_url_result';
      requestId: string;
      ok: boolean;
      result?: ProviderResolveResult;
      error?: string;
    }
  | {
      type: 'bot:search_youtube_result';
      requestId: string;
      ok: boolean;
      results?: ProviderSearchResult[];
      error?: string;
    };

export type WsBotOutboundMessage =
  | {
      type: 'api:command';
      command: BotCommand;
    }
  | {
      type: 'api:guild_snapshot';
      guildId: string;
      queue: QueueItem[];
      settings: GuildSettings;
      currentTrack: QueueItem | null;
      voiceChannelId?: string | null;
      revision: number;
    }
  | {
      type: 'api:resolve_url';
      requestId: string;
      url: string;
    }
  | {
      type: 'api:search_youtube';
      requestId: string;
      query: string;
      limit?: number;
    };

export type WsClientMessage =
  | {
      type: 'state:update';
      state: GuildRuntimeState;
    }
  | {
      type: 'error';
      message: string;
    };
