import type {
  GuildSettings,
  LibraryTrack,
  PlaybackHistoryEntry,
  PlaybackStatus,
  Playlist,
  PlaylistTrack,
  QueueItem,
  RepeatMode,
} from '@music-discord/shared';

export interface PlayerSnapshotRecord {
  guildId: string;
  currentQueueItemId: string | null;
  status: PlaybackStatus;
  positionMs: number;
  voiceChannelId: string | null;
  voiceChannelName: string | null;
  revision: number;
  updatedAt: string;
}

export interface CreateLibraryTrackInput {
  guildId: string;
  title: string;
  artist: string;
  coverUrl?: string | null;
  durationMs?: number | null;
  source: LibraryTrack['source'];
  storageKind: LibraryTrack['storageKind'];
  externalUrl?: string | null;
  storagePath?: string | null;
  mimeType?: string | null;
  fileSizeBytes?: number | null;
  playable: boolean;
  complianceNote?: string | null;
  defaultStartMs?: number | null;
  defaultEndMs?: number | null;
  addedByUserId: string;
}

export interface AddQueueItemInput {
  guildId: string;
  trackId?: string | null;
  title: string;
  artist: string;
  coverUrl?: string | null;
  durationMs?: number | null;
  source: QueueItem['source'];
  storageKind: QueueItem['storageKind'];
  sourceUrl?: string | null;
  storagePath?: string | null;
  startMs?: number | null;
  endMs?: number | null;
  requestedByUserId: string;
  requestedByName: string;
  insertAtFront?: boolean;
}

export interface DataRepository {
  // Guild settings
  getGuildSettings(guildId: string): Promise<GuildSettings>;
  upsertGuildSettings(
    guildId: string,
    patch: Partial<Omit<GuildSettings, 'guildId' | 'updatedAt'>>
  ): Promise<GuildSettings>;

  // Queue
  getQueue(guildId: string): Promise<QueueItem[]>;
  getQueueItem(guildId: string, itemId: string): Promise<QueueItem | null>;
  addQueueItem(input: AddQueueItemInput): Promise<QueueItem>;
  updateQueueItemClip(
    guildId: string,
    itemId: string,
    startMs: number | null,
    endMs: number | null
  ): Promise<QueueItem | null>;
  removeQueueItem(guildId: string, itemId: string): Promise<boolean>;
  clearQueue(guildId: string): Promise<void>;
  reorderQueue(guildId: string, orderedIds: string[]): Promise<QueueItem[]>;
  replaceQueue(guildId: string, items: AddQueueItemInput[]): Promise<QueueItem[]>;

  // Library
  getLibraryTracks(guildId: string, query?: string, sourceFilter?: string): Promise<LibraryTrack[]>;
  getLibraryTrack(guildId: string, trackId: string): Promise<LibraryTrack | null>;
  createLibraryTrack(input: CreateLibraryTrackInput): Promise<LibraryTrack>;
  updateLibraryTrack(
    guildId: string,
    trackId: string,
    patch: {
      title?: string;
      artist?: string;
      defaultStartMs?: number | null;
      defaultEndMs?: number | null;
      isFavorite?: boolean;
    }
  ): Promise<LibraryTrack | null>;
  reorderLibraryTracks(guildId: string, orderedIds: string[]): Promise<LibraryTrack[]>;
  deleteLibraryTrack(guildId: string, trackId: string): Promise<LibraryTrack | null>;

  // Playlists
  getPlaylists(guildId: string): Promise<Playlist[]>;
  getPlaylist(guildId: string, playlistId: string): Promise<Playlist | null>;
  createPlaylist(input: {
    guildId: string;
    name: string;
    description?: string | null;
    repeatMode?: RepeatMode;
    shuffle?: boolean;
    createdByUserId: string;
  }): Promise<Playlist>;
  updatePlaylist(
    guildId: string,
    playlistId: string,
    patch: {
      name?: string;
      description?: string | null;
      repeatMode?: RepeatMode;
      shuffle?: boolean;
    }
  ): Promise<Playlist | null>;
  deletePlaylist(guildId: string, playlistId: string): Promise<boolean>;
  addPlaylistTrack(input: {
    guildId: string;
    playlistId: string;
    trackId: string;
    startMs?: number | null;
    endMs?: number | null;
  }): Promise<PlaylistTrack | null>;
  updatePlaylistTrackClip(
    guildId: string,
    playlistId: string,
    playlistTrackId: string,
    startMs: number | null,
    endMs: number | null
  ): Promise<PlaylistTrack | null>;
  removePlaylistTrack(guildId: string, playlistId: string, playlistTrackId: string): Promise<boolean>;
  reorderPlaylistTracks(
    guildId: string,
    playlistId: string,
    orderedPlaylistTrackIds: string[]
  ): Promise<Playlist | null>;

  // Playback history
  pushHistory(guildId: string, track: PlaybackHistoryEntry['track']): Promise<void>;
  popHistory(guildId: string): Promise<PlaybackHistoryEntry | null>;
  getHistory(guildId: string, limit?: number): Promise<PlaybackHistoryEntry[]>;
  getHistoryCount(guildId: string): Promise<number>;

  // Recovery snapshot
  getPlayerSnapshot(guildId: string): Promise<PlayerSnapshotRecord | null>;
  upsertPlayerSnapshot(snapshot: Omit<PlayerSnapshotRecord, 'updatedAt'>): Promise<void>;
}
