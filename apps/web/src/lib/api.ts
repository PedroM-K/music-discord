import type {
  GuildRuntimeState,
  GuildSettings,
  LibraryTrack,
  LyricsResult,
  MusicSource,
  PlaybackHistoryEntry,
  Playlist,
  ProviderResolveResult,
  ProviderSearchResult,
  QueueItem,
  RepeatMode,
  UserSession,
} from '@music-discord/shared';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) || '';

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(init?.headers ?? {}),
    },
  });

  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Erro na requisição (${res.status})`);
  }
  return data;
}

export const api = {
  getLoginUrl: () => `${API_BASE}/api/auth/discord/login`,

  getMe: async (): Promise<{
    authenticated: boolean;
    oauthConfigured: boolean;
    botInviteUrl?: string | null;
    user?: UserSession;
  }> => {
    const res = await fetch(`${API_BASE}/api/auth/me`, { credentials: 'include' });
    const data = await res.json();
    return data;
  },

  logout: () => requestJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  // Music providers
  resolveUrl: (url: string) =>
    requestJson<{ result: ProviderResolveResult }>('/api/music/resolve', {
      method: 'POST',
      body: JSON.stringify({ url }),
    }),

  searchMusic: (q: string, source: MusicSource | 'all' | 'open' = 'all') => {
    const params = new URLSearchParams({ q, source });
    return requestJson<{ results: ProviderSearchResult[]; warnings: string[] }>(
      `/api/music/search?${params.toString()}`
    );
  },

  // Guild state & settings
  getGuildState: (guildId: string) =>
    requestJson<{ state: GuildRuntimeState }>(`/api/guilds/${guildId}/state`),

  getSettings: (guildId: string) =>
    requestJson<{ settings: GuildSettings }>(`/api/guilds/${guildId}/settings`),

  updateSettings: (
    guildId: string,
    patch: Partial<Omit<GuildSettings, 'guildId' | 'updatedAt'>>
  ) =>
    requestJson<{ state: GuildRuntimeState }>(`/api/guilds/${guildId}/settings`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  // Player controls
  joinVoice: (guildId: string, voiceChannelId: string) =>
    requestJson<{ state: GuildRuntimeState }>(`/api/guilds/${guildId}/player/join`, {
      method: 'POST',
      body: JSON.stringify({ voiceChannelId }),
    }),

  leaveVoice: (guildId: string) =>
    requestJson<{ state: GuildRuntimeState }>(`/api/guilds/${guildId}/player/leave`, {
      method: 'POST',
    }),

  play: (guildId: string, queueItemId?: string) =>
    requestJson<{ state: GuildRuntimeState }>(`/api/guilds/${guildId}/player/play`, {
      method: 'POST',
      body: JSON.stringify(queueItemId ? { queueItemId } : {}),
    }),

  pause: (guildId: string) =>
    requestJson<{ state: GuildRuntimeState }>(`/api/guilds/${guildId}/player/pause`, {
      method: 'POST',
    }),

  resume: (guildId: string) =>
    requestJson<{ state: GuildRuntimeState }>(`/api/guilds/${guildId}/player/resume`, {
      method: 'POST',
    }),

  skip: (guildId: string) =>
    requestJson<{ state: GuildRuntimeState }>(`/api/guilds/${guildId}/player/skip`, {
      method: 'POST',
    }),

  previous: (guildId: string) =>
    requestJson<{ state: GuildRuntimeState }>(`/api/guilds/${guildId}/player/previous`, {
      method: 'POST',
    }),

  stop: (guildId: string) =>
    requestJson<{ state: GuildRuntimeState }>(`/api/guilds/${guildId}/player/stop`, {
      method: 'POST',
    }),

  seek: (guildId: string, positionMs: number) =>
    requestJson<{ state: GuildRuntimeState }>(`/api/guilds/${guildId}/player/seek`, {
      method: 'POST',
      body: JSON.stringify({ positionMs }),
    }),

  getHistory: (guildId: string) =>
    requestJson<{ history: PlaybackHistoryEntry[] }>(`/api/guilds/${guildId}/history`),

  getLyrics: (title: string, artist?: string) => {
    const params = new URLSearchParams({ title });
    if (artist) params.set('artist', artist);
    return requestJson<{ lyrics: LyricsResult }>(`/api/music/lyrics?${params.toString()}`);
  },

  playFavorites: (guildId: string) =>
    requestJson<{ state: GuildRuntimeState; enqueuedCount: number }>(
      `/api/guilds/${guildId}/playlists/play-favorites`,
      { method: 'POST' }
    ),

  setVolume: (guildId: string, payload: { volume?: number; delta?: number }) =>
    requestJson<{ state: GuildRuntimeState }>(`/api/guilds/${guildId}/player/volume`, {
      method: 'POST',
      body: JSON.stringify({ ...payload, gradual: true }),
    }),

  // Queue
  enqueue: (
    guildId: string,
    payload: {
      trackId?: string | null;
      title: string;
      artist: string;
      coverUrl?: string | null;
      durationMs?: number | null;
      source: MusicSource;
      storageKind: 'stored_file' | 'external_reference';
      sourceUrl?: string | null;
      storagePath?: string | null;
      startMs?: number | null;
      endMs?: number | null;
      playNow?: boolean;
    }
  ) =>
    requestJson<{ item: QueueItem; state: GuildRuntimeState }>(`/api/guilds/${guildId}/queue`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateQueueClip: (
    guildId: string,
    itemId: string,
    startMs: number | null,
    endMs: number | null
  ) =>
    requestJson<{ state: GuildRuntimeState }>(
      `/api/guilds/${guildId}/queue/${itemId}/clip`,
      {
        method: 'PATCH',
        body: JSON.stringify({ startMs, endMs }),
      }
    ),

  removeQueueItem: (guildId: string, itemId: string) =>
    requestJson<{ state: GuildRuntimeState }>(`/api/guilds/${guildId}/queue/${itemId}`, {
      method: 'DELETE',
    }),

  clearQueue: (guildId: string) =>
    requestJson<{ state: GuildRuntimeState }>(`/api/guilds/${guildId}/queue`, {
      method: 'DELETE',
    }),

  reorderQueue: (guildId: string, orderedIds: string[], expectedRevision?: number) =>
    requestJson<{ state: GuildRuntimeState }>(`/api/guilds/${guildId}/queue/reorder`, {
      method: 'PUT',
      body: JSON.stringify({ orderedIds, expectedRevision }),
    }),

  saveQueueAsPlaylist: (guildId: string, name: string, description?: string) =>
    requestJson<{ playlist: Playlist }>(`/api/guilds/${guildId}/queue/save-playlist`, {
      method: 'POST',
      body: JSON.stringify({ name, description }),
    }),

  // Library
  getLibrary: (guildId: string, q?: string, source?: string) => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (source && source !== 'all') params.set('source', source);
    return requestJson<{ tracks: LibraryTrack[] }>(
      `/api/guilds/${guildId}/library?${params.toString()}`
    );
  },

  addLibraryReference: (
    guildId: string,
    payload: {
      title: string;
      artist: string;
      coverUrl?: string | null;
      durationMs?: number | null;
      source: MusicSource;
      storageKind: 'external_reference' | 'stored_file';
      externalUrl?: string | null;
      playable: boolean;
      complianceNote?: string | null;
      defaultStartMs?: number | null;
      defaultEndMs?: number | null;
    }
  ) =>
    requestJson<{ track: LibraryTrack }>(`/api/guilds/${guildId}/library`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  uploadAudioFile: (guildId: string, formData: FormData) =>
    requestJson<{ track: LibraryTrack }>(`/api/guilds/${guildId}/library/upload`, {
      method: 'POST',
      body: formData,
    }),

  updateLibraryTrack: (
    guildId: string,
    trackId: string,
    patch: {
      title?: string;
      artist?: string;
      defaultStartMs?: number | null;
      defaultEndMs?: number | null;
      isFavorite?: boolean;
    }
  ) =>
    requestJson<{ track: LibraryTrack }>(`/api/guilds/${guildId}/library/${trackId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteLibraryTrack: (guildId: string, trackId: string) =>
    requestJson<{ ok: boolean }>(`/api/guilds/${guildId}/library/${trackId}`, {
      method: 'DELETE',
    }),

  enqueueLibraryTrack: (
    guildId: string,
    trackId: string,
    options?: { startMs?: number | null; endMs?: number | null; playNow?: boolean }
  ) =>
    requestJson<{ item: QueueItem; state: GuildRuntimeState }>(
      `/api/guilds/${guildId}/library/${trackId}/enqueue`,
      {
        method: 'POST',
        body: JSON.stringify(options ?? {}),
      }
    ),

  playLibraryTracks: (
    guildId: string,
    payload: { trackIds: string[]; startTrackId?: string; shuffle?: boolean }
  ) =>
    requestJson<{ state: GuildRuntimeState; enqueuedCount: number }>(
      `/api/guilds/${guildId}/library/play`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  reorderLibraryTracks: (guildId: string, orderedIds: string[]) =>
    requestJson<{ tracks: LibraryTrack[] }>(`/api/guilds/${guildId}/library/reorder`, {
      method: 'PUT',
      body: JSON.stringify({ orderedIds }),
    }),

  // Playlists
  getPlaylists: (guildId: string) =>
    requestJson<{ playlists: Playlist[] }>(`/api/guilds/${guildId}/playlists`),

  createPlaylist: (
    guildId: string,
    payload: { name: string; description?: string | null; repeatMode?: RepeatMode; shuffle?: boolean }
  ) =>
    requestJson<{ playlist: Playlist }>(`/api/guilds/${guildId}/playlists`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updatePlaylist: (
    guildId: string,
    playlistId: string,
    patch: { name?: string; description?: string | null; repeatMode?: RepeatMode; shuffle?: boolean }
  ) =>
    requestJson<{ playlist: Playlist }>(`/api/guilds/${guildId}/playlists/${playlistId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deletePlaylist: (guildId: string, playlistId: string) =>
    requestJson<{ ok: boolean }>(`/api/guilds/${guildId}/playlists/${playlistId}`, {
      method: 'DELETE',
    }),

  addPlaylistTrack: (
    guildId: string,
    playlistId: string,
    payload: { trackId: string; startMs?: number | null; endMs?: number | null }
  ) =>
    requestJson<{ playlist: Playlist }>(
      `/api/guilds/${guildId}/playlists/${playlistId}/tracks`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  addPlaylistTracksBatch: (
    guildId: string,
    playlistId: string,
    items: Array<{ trackId: string; startMs?: number | null; endMs?: number | null }>
  ) =>
    requestJson<{ addedCount: number; playlist: Playlist }>(
      `/api/guilds/${guildId}/playlists/${playlistId}/tracks/batch`,
      {
        method: 'POST',
        body: JSON.stringify({ items }),
      }
    ),

  duplicatePlaylist: (guildId: string, playlistId: string, name?: string) =>
    requestJson<{ playlist: Playlist }>(
      `/api/guilds/${guildId}/playlists/${playlistId}/duplicate`,
      {
        method: 'POST',
        body: JSON.stringify(name ? { name } : {}),
      }
    ),

  updatePlaylistTrackClip: (
    guildId: string,
    playlistId: string,
    ptId: string,
    startMs: number | null,
    endMs: number | null
  ) =>
    requestJson<{ playlist: Playlist }>(
      `/api/guilds/${guildId}/playlists/${playlistId}/tracks/${ptId}/clip`,
      {
        method: 'PATCH',
        body: JSON.stringify({ startMs, endMs }),
      }
    ),

  removePlaylistTrack: (guildId: string, playlistId: string, ptId: string) =>
    requestJson<{ playlist: Playlist }>(
      `/api/guilds/${guildId}/playlists/${playlistId}/tracks/${ptId}`,
      {
        method: 'DELETE',
      }
    ),

  reorderPlaylistTracks: (
    guildId: string,
    playlistId: string,
    orderedPlaylistTrackIds: string[]
  ) =>
    requestJson<{ playlist: Playlist }>(
      `/api/guilds/${guildId}/playlists/${playlistId}/reorder`,
      {
        method: 'PUT',
        body: JSON.stringify({ orderedPlaylistTrackIds }),
      }
    ),

  playPlaylist: (
    guildId: string,
    playlistId: string,
    options?: { shuffle?: boolean; replaceQueue?: boolean }
  ) =>
    requestJson<{ state: GuildRuntimeState; enqueuedCount: number }>(
      `/api/guilds/${guildId}/playlists/${playlistId}/play`,
      {
        method: 'POST',
        body: JSON.stringify(options ?? {}),
      }
    ),
};
