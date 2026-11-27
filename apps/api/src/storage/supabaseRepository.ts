import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  GuildSettings,
  LibraryTrack,
  PlaybackHistoryEntry,
  Playlist,
  PlaylistTrack,
  QueueItem,
} from '@music-discord/shared';
import type {
  AddQueueItemInput,
  CreateLibraryTrackInput,
  DataRepository,
  PlayerSnapshotRecord,
} from './repository.js';

function mapSettings(row: Record<string, unknown>): GuildSettings {
  return {
    guildId: String(row.guild_id),
    guildName: String(row.guild_name ?? 'Servidor Discord'),
    volume: Number(row.volume ?? 80),
    repeatMode: (row.repeat_mode as GuildSettings['repeatMode']) ?? 'off',
    shuffle: Boolean(row.shuffle),
    autoplay: Boolean(row.autoplay),
    audioFilter: (row.audio_filter as GuildSettings['audioFilter']) ?? 'off',
    stay247: Boolean(row.stay_247),
    inactivityTimeoutMs: Number(row.inactivity_timeout_ms ?? 300000),
    recoverQueueOnRestart: row.recover_queue_on_restart !== false,
    updatedAt: String(row.updated_at ?? new Date().toISOString()),
  };
}

function mapLibraryTrack(row: Record<string, unknown>, playlistIds?: string[]): LibraryTrack {
  return {
    id: String(row.id),
    guildId: String(row.guild_id),
    title: String(row.title),
    artist: String(row.artist ?? 'Desconhecido'),
    coverUrl: (row.cover_url as string | null) ?? null,
    durationMs: row.duration_ms !== null && row.duration_ms !== undefined ? Number(row.duration_ms) : null,
    source: row.source as LibraryTrack['source'],
    storageKind: row.storage_kind as LibraryTrack['storageKind'],
    externalUrl: (row.external_url as string | null) ?? null,
    storagePath: (row.storage_path as string | null) ?? null,
    mimeType: (row.mime_type as string | null) ?? null,
    fileSizeBytes:
      row.file_size_bytes !== null && row.file_size_bytes !== undefined
        ? Number(row.file_size_bytes)
        : null,
    playable: Boolean(row.playable),
    complianceNote: (row.compliance_note as string | null) ?? null,
    defaultStartMs:
      row.default_start_ms !== null && row.default_start_ms !== undefined
        ? Number(row.default_start_ms)
        : null,
    defaultEndMs:
      row.default_end_ms !== null && row.default_end_ms !== undefined
        ? Number(row.default_end_ms)
        : null,
    isFavorite: Boolean(row.is_favorite),
    addedByUserId: String(row.added_by_user_id),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    playlistIds,
  };
}

function mapQueueItem(row: Record<string, unknown>): QueueItem {
  return {
    id: String(row.id),
    guildId: String(row.guild_id),
    trackId: (row.track_id as string | null) ?? null,
    title: String(row.title),
    artist: String(row.artist ?? 'Desconhecido'),
    coverUrl: (row.cover_url as string | null) ?? null,
    durationMs: row.duration_ms !== null && row.duration_ms !== undefined ? Number(row.duration_ms) : null,
    source: row.source as QueueItem['source'],
    storageKind: row.storage_kind as QueueItem['storageKind'],
    sourceUrl: (row.source_url as string | null) ?? null,
    storagePath: (row.storage_path as string | null) ?? null,
    startMs: row.start_ms !== null && row.start_ms !== undefined ? Number(row.start_ms) : null,
    endMs: row.end_ms !== null && row.end_ms !== undefined ? Number(row.end_ms) : null,
    position: Number(row.position),
    requestedByUserId: String(row.requested_by_user_id),
    requestedByName: String(row.requested_by_name),
    createdAt: String(row.created_at),
  };
}

export class SupabaseRepository implements DataRepository {
  public readonly client: SupabaseClient;
  private readonly defaultInactivityMs: number;

  constructor(supabaseUrl: string, serviceRoleKey: string, defaultInactivityMs = 300000) {
    this.client = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    this.defaultInactivityMs = defaultInactivityMs;
  }

  async getGuildSettings(guildId: string): Promise<GuildSettings> {
    const { data, error } = await this.client
      .from('guild_settings')
      .select('*')
      .eq('guild_id', guildId)
      .maybeSingle();

    if (error) throw error;
    if (data) return mapSettings(data);

    const { data: inserted, error: insertError } = await this.client
      .from('guild_settings')
      .upsert(
        {
          guild_id: guildId,
          guild_name: 'Servidor Discord',
          volume: 80,
          repeat_mode: 'off',
          shuffle: false,
          autoplay: false,
          audio_filter: 'off',
          stay_247: false,
          inactivity_timeout_ms: this.defaultInactivityMs,
          recover_queue_on_restart: true,
        },
        { onConflict: 'guild_id' }
      )
      .select('*')
      .single();

    if (insertError) throw insertError;
    return mapSettings(inserted);
  }

  async upsertGuildSettings(
    guildId: string,
    patch: Partial<Omit<GuildSettings, 'guildId' | 'updatedAt'>>
  ): Promise<GuildSettings> {
    const current = await this.getGuildSettings(guildId);
    const payload = {
      guild_id: guildId,
      guild_name: patch.guildName ?? current.guildName,
      volume: patch.volume ?? current.volume,
      repeat_mode: patch.repeatMode ?? current.repeatMode,
      shuffle: patch.shuffle ?? current.shuffle,
      autoplay: patch.autoplay ?? current.autoplay,
      audio_filter: patch.audioFilter ?? current.audioFilter,
      stay_247: patch.stay247 ?? current.stay247,
      inactivity_timeout_ms: patch.inactivityTimeoutMs ?? current.inactivityTimeoutMs,
      recover_queue_on_restart: patch.recoverQueueOnRestart ?? current.recoverQueueOnRestart,
      updated_at: new Date().toISOString(),
    };
    const { data, error } = await this.client
      .from('guild_settings')
      .upsert(payload, { onConflict: 'guild_id' })
      .select('*')
      .single();
    if (error) throw error;
    return mapSettings(data);
  }

  async getQueue(guildId: string): Promise<QueueItem[]> {
    const { data, error } = await this.client
      .from('queue_items')
      .select('*')
      .eq('guild_id', guildId)
      .order('position', { ascending: true });
    if (error) throw error;
    return (data ?? []).map(mapQueueItem);
  }

  async getQueueItem(guildId: string, itemId: string): Promise<QueueItem | null> {
    const { data, error } = await this.client
      .from('queue_items')
      .select('*')
      .eq('guild_id', guildId)
      .eq('id', itemId)
      .maybeSingle();
    if (error) throw error;
    return data ? mapQueueItem(data) : null;
  }

  async addQueueItem(input: AddQueueItemInput): Promise<QueueItem> {
    const existing = await this.getQueue(input.guildId);
    let position = existing.length;

    if (input.insertAtFront && existing.length > 0) {
      position = 0;
      for (let i = 0; i < existing.length; i += 1) {
        const { error: shiftErr } = await this.client
          .from('queue_items')
          .update({ position: i + 1 })
          .eq('id', existing[i].id);
        if (shiftErr) throw shiftErr;
      }
    }

    const { data, error } = await this.client
      .from('queue_items')
      .insert({
        guild_id: input.guildId,
        track_id: input.trackId ?? null,
        title: input.title,
        artist: input.artist,
        cover_url: input.coverUrl ?? null,
        duration_ms: input.durationMs ?? null,
        source: input.source,
        storage_kind: input.storageKind,
        source_url: input.sourceUrl ?? null,
        storage_path: input.storagePath ?? null,
        start_ms: input.startMs ?? null,
        end_ms: input.endMs ?? null,
        position,
        requested_by_user_id: input.requestedByUserId,
        requested_by_name: input.requestedByName,
      })
      .select('*')
      .single();

    if (error) throw error;
    return mapQueueItem(data);
  }

  async updateQueueItemClip(
    guildId: string,
    itemId: string,
    startMs: number | null,
    endMs: number | null
  ): Promise<QueueItem | null> {
    const { data, error } = await this.client
      .from('queue_items')
      .update({ start_ms: startMs, end_ms: endMs })
      .eq('guild_id', guildId)
      .eq('id', itemId)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    return data ? mapQueueItem(data) : null;
  }

  async removeQueueItem(guildId: string, itemId: string): Promise<boolean> {
    const { data, error } = await this.client
      .from('queue_items')
      .delete()
      .eq('guild_id', guildId)
      .eq('id', itemId)
      .select('id');
    if (error) throw error;
    if (!data || data.length === 0) return false;

    const remaining = await this.getQueue(guildId);
    for (let i = 0; i < remaining.length; i += 1) {
      if (remaining[i].position !== i) {
        await this.client.from('queue_items').update({ position: i }).eq('id', remaining[i].id);
      }
    }
    return true;
  }

  async clearQueue(guildId: string): Promise<void> {
    const { error } = await this.client.from('queue_items').delete().eq('guild_id', guildId);
    if (error) throw error;
  }

  async reorderQueue(guildId: string, orderedIds: string[]): Promise<QueueItem[]> {
    const existing = await this.getQueue(guildId);
    const byId = new Map(existing.map((item) => [item.id, item]));
    const reordered: QueueItem[] = [];
    const seen = new Set<string>();

    for (const id of orderedIds) {
      const found = byId.get(id);
      if (found && !seen.has(id)) {
        seen.add(id);
        reordered.push(found);
      }
    }
    for (const item of existing) {
      if (!seen.has(item.id)) {
        reordered.push(item);
      }
    }

    for (let i = 0; i < reordered.length; i += 1) {
      const { error } = await this.client
        .from('queue_items')
        .update({ position: i })
        .eq('guild_id', guildId)
        .eq('id', reordered[i].id);
      if (error) throw error;
    }

    return this.getQueue(guildId);
  }

  async replaceQueue(guildId: string, items: AddQueueItemInput[]): Promise<QueueItem[]> {
    await this.clearQueue(guildId);
    if (items.length === 0) return [];

    const rows = items.map((item, idx) => ({
      guild_id: guildId,
      track_id: item.trackId ?? null,
      title: item.title,
      artist: item.artist,
      cover_url: item.coverUrl ?? null,
      duration_ms: item.durationMs ?? null,
      source: item.source,
      storage_kind: item.storageKind,
      source_url: item.sourceUrl ?? null,
      storage_path: item.storagePath ?? null,
      start_ms: item.startMs ?? null,
      end_ms: item.endMs ?? null,
      position: idx,
      requested_by_user_id: item.requestedByUserId,
      requested_by_name: item.requestedByName,
    }));

    const { data, error } = await this.client.from('queue_items').insert(rows).select('*');
    if (error) throw error;
    return (data ?? []).map(mapQueueItem).sort((a, b) => a.position - b.position);
  }

  async getLibraryTracks(
    guildId: string,
    query?: string,
    sourceFilter?: string
  ): Promise<LibraryTrack[]> {
    let builder = this.client
      .from('library_tracks')
      .select('*')
      .eq('guild_id', guildId)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: false });

    if (sourceFilter && sourceFilter !== 'all') {
      builder = builder.eq('source', sourceFilter);
    }

    const { data, error } = await builder;
    if (error) throw error;

    const tracks = (data ?? []) as Record<string, unknown>[];
    const trackIds = tracks.map((t) => String(t.id));

    const playlistMap = new Map<string, string[]>();
    if (trackIds.length > 0) {
      const { data: ptRows } = await this.client
        .from('playlist_tracks')
        .select('track_id, playlist_id')
        .in('track_id', trackIds);
      for (const row of ptRows ?? []) {
        const tid = String(row.track_id);
        const pid = String(row.playlist_id);
        const list = playlistMap.get(tid) ?? [];
        if (!list.includes(pid)) list.push(pid);
        playlistMap.set(tid, list);
      }
    }

    let mapped = tracks.map((row) => mapLibraryTrack(row, playlistMap.get(String(row.id)) ?? []));
    if (query && query.trim()) {
      const q = query.trim().toLowerCase();
      mapped = mapped.filter(
        (t) => t.title.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q)
      );
    }
    return mapped;
  }

  async getLibraryTrack(guildId: string, trackId: string): Promise<LibraryTrack | null> {
    const { data, error } = await this.client
      .from('library_tracks')
      .select('*')
      .eq('guild_id', guildId)
      .eq('id', trackId)
      .maybeSingle();
    if (error) throw error;
    return data ? mapLibraryTrack(data) : null;
  }

  async createLibraryTrack(input: CreateLibraryTrackInput): Promise<LibraryTrack> {
    const { data: minRow } = await this.client
      .from('library_tracks')
      .select('sort_order')
      .eq('guild_id', input.guildId)
      .order('sort_order', { ascending: true })
      .limit(1)
      .maybeSingle();
    const nextOrder =
      minRow?.sort_order !== undefined && minRow?.sort_order !== null
        ? Number(minRow.sort_order) - 1
        : 0;

    const { data, error } = await this.client
      .from('library_tracks')
      .insert({
        guild_id: input.guildId,
        title: input.title,
        artist: input.artist,
        cover_url: input.coverUrl ?? null,
        duration_ms: input.durationMs ?? null,
        source: input.source,
        storage_kind: input.storageKind,
        external_url: input.externalUrl ?? null,
        storage_path: input.storagePath ?? null,
        mime_type: input.mimeType ?? null,
        file_size_bytes: input.fileSizeBytes ?? null,
        playable: input.playable,
        compliance_note: input.complianceNote ?? null,
        default_start_ms: input.defaultStartMs ?? null,
        default_end_ms: input.defaultEndMs ?? null,
        sort_order: nextOrder,
        added_by_user_id: input.addedByUserId,
      })
      .select('*')
      .single();
    if (error) throw error;
    return mapLibraryTrack(data, []);
  }

  async reorderLibraryTracks(guildId: string, orderedIds: string[]): Promise<LibraryTrack[]> {
    const existing = await this.getLibraryTracks(guildId);
    const byId = new Map(existing.map((t) => [t.id, t]));
    const reordered: LibraryTrack[] = [];
    const seen = new Set<string>();
    for (const id of orderedIds) {
      const found = byId.get(id);
      if (found && !seen.has(id)) {
        seen.add(id);
        reordered.push(found);
      }
    }
    for (const t of existing) {
      if (!seen.has(t.id)) reordered.push(t);
    }
    for (let i = 0; i < reordered.length; i += 1) {
      const { error } = await this.client
        .from('library_tracks')
        .update({ sort_order: i })
        .eq('guild_id', guildId)
        .eq('id', reordered[i].id);
      if (error) throw error;
    }
    return this.getLibraryTracks(guildId);
  }

  async updateLibraryTrack(
    guildId: string,
    trackId: string,
    patch: {
      title?: string;
      artist?: string;
      defaultStartMs?: number | null;
      defaultEndMs?: number | null;
      isFavorite?: boolean;
    }
  ): Promise<LibraryTrack | null> {
    const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (patch.title !== undefined) updates.title = patch.title;
    if (patch.artist !== undefined) updates.artist = patch.artist;
    if (patch.defaultStartMs !== undefined) updates.default_start_ms = patch.defaultStartMs;
    if (patch.defaultEndMs !== undefined) updates.default_end_ms = patch.defaultEndMs;
    if (patch.isFavorite !== undefined) updates.is_favorite = patch.isFavorite;

    const { data, error } = await this.client
      .from('library_tracks')
      .update(updates)
      .eq('guild_id', guildId)
      .eq('id', trackId)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    return data ? mapLibraryTrack(data) : null;
  }

  async deleteLibraryTrack(guildId: string, trackId: string): Promise<LibraryTrack | null> {
    const existing = await this.getLibraryTrack(guildId, trackId);
    if (!existing) return null;
    const { error } = await this.client
      .from('library_tracks')
      .delete()
      .eq('guild_id', guildId)
      .eq('id', trackId);
    if (error) throw error;
    return existing;
  }

  async getPlaylists(guildId: string): Promise<Playlist[]> {
    const { data: playlists, error } = await this.client
      .from('playlists')
      .select('*')
      .eq('guild_id', guildId)
      .order('updated_at', { ascending: false });
    if (error) throw error;

    const results: Playlist[] = [];
    for (const row of playlists ?? []) {
      const full = await this.getPlaylist(guildId, String(row.id));
      if (full) results.push(full);
    }
    return results;
  }

  async getPlaylist(guildId: string, playlistId: string): Promise<Playlist | null> {
    const { data: playlist, error } = await this.client
      .from('playlists')
      .select('*')
      .eq('guild_id', guildId)
      .eq('id', playlistId)
      .maybeSingle();
    if (error) throw error;
    if (!playlist) return null;

    const { data: ptRows, error: ptErr } = await this.client
      .from('playlist_tracks')
      .select('*, library_tracks(*)')
      .eq('playlist_id', playlistId)
      .order('position', { ascending: true });
    if (ptErr) throw ptErr;

    const tracks: PlaylistTrack[] = (ptRows ?? [])
      .filter((r) => r.library_tracks)
      .map((r) => ({
        id: String(r.id),
        playlistId: String(r.playlist_id),
        trackId: String(r.track_id),
        position: Number(r.position),
        startMs: r.start_ms !== null && r.start_ms !== undefined ? Number(r.start_ms) : null,
        endMs: r.end_ms !== null && r.end_ms !== undefined ? Number(r.end_ms) : null,
        track: mapLibraryTrack(r.library_tracks as Record<string, unknown>),
      }));

    return {
      id: String(playlist.id),
      guildId: String(playlist.guild_id),
      name: String(playlist.name),
      description: (playlist.description as string | null) ?? null,
      repeatMode: playlist.repeat_mode as Playlist['repeatMode'],
      shuffle: Boolean(playlist.shuffle),
      createdByUserId: String(playlist.created_by_user_id),
      createdAt: String(playlist.created_at),
      updatedAt: String(playlist.updated_at),
      tracks,
    };
  }

  async createPlaylist(input: {
    guildId: string;
    name: string;
    description?: string | null;
    repeatMode?: Playlist['repeatMode'];
    shuffle?: boolean;
    createdByUserId: string;
  }): Promise<Playlist> {
    const { data, error } = await this.client
      .from('playlists')
      .insert({
        guild_id: input.guildId,
        name: input.name,
        description: input.description ?? null,
        repeat_mode: input.repeatMode ?? 'off',
        shuffle: input.shuffle ?? false,
        created_by_user_id: input.createdByUserId,
      })
      .select('*')
      .single();
    if (error) throw error;
    return {
      id: String(data.id),
      guildId: String(data.guild_id),
      name: String(data.name),
      description: (data.description as string | null) ?? null,
      repeatMode: data.repeat_mode as Playlist['repeatMode'],
      shuffle: Boolean(data.shuffle),
      createdByUserId: String(data.created_by_user_id),
      createdAt: String(data.created_at),
      updatedAt: String(data.updated_at),
      tracks: [],
    };
  }

  async updatePlaylist(
    guildId: string,
    playlistId: string,
    patch: {
      name?: string;
      description?: string | null;
      repeatMode?: Playlist['repeatMode'];
      shuffle?: boolean;
    }
  ): Promise<Playlist | null> {
    const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (patch.name !== undefined) updates.name = patch.name;
    if (patch.description !== undefined) updates.description = patch.description;
    if (patch.repeatMode !== undefined) updates.repeat_mode = patch.repeatMode;
    if (patch.shuffle !== undefined) updates.shuffle = patch.shuffle;

    const { data, error } = await this.client
      .from('playlists')
      .update(updates)
      .eq('guild_id', guildId)
      .eq('id', playlistId)
      .select('id')
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return this.getPlaylist(guildId, playlistId);
  }

  async deletePlaylist(guildId: string, playlistId: string): Promise<boolean> {
    const { data, error } = await this.client
      .from('playlists')
      .delete()
      .eq('guild_id', guildId)
      .eq('id', playlistId)
      .select('id');
    if (error) throw error;
    return Boolean(data && data.length > 0);
  }

  async addPlaylistTrack(input: {
    guildId: string;
    playlistId: string;
    trackId: string;
    startMs?: number | null;
    endMs?: number | null;
  }): Promise<PlaylistTrack | null> {
    const playlist = await this.getPlaylist(input.guildId, input.playlistId);
    const track = await this.getLibraryTrack(input.guildId, input.trackId);
    if (!playlist || !track) return null;

    const position = playlist.tracks.length;
    const { data, error } = await this.client
      .from('playlist_tracks')
      .insert({
        playlist_id: input.playlistId,
        track_id: input.trackId,
        position,
        start_ms: input.startMs ?? track.defaultStartMs ?? null,
        end_ms: input.endMs ?? track.defaultEndMs ?? null,
      })
      .select('*')
      .single();
    if (error) throw error;

    await this.client
      .from('playlists')
      .update({ updated_at: new Date().toISOString() })
      .eq('id', input.playlistId);

    return {
      id: String(data.id),
      playlistId: String(data.playlist_id),
      trackId: String(data.track_id),
      position: Number(data.position),
      startMs: data.start_ms !== null && data.start_ms !== undefined ? Number(data.start_ms) : null,
      endMs: data.end_ms !== null && data.end_ms !== undefined ? Number(data.end_ms) : null,
      track,
    };
  }

  async updatePlaylistTrackClip(
    guildId: string,
    playlistId: string,
    playlistTrackId: string,
    startMs: number | null,
    endMs: number | null
  ): Promise<PlaylistTrack | null> {
    const playlist = await this.getPlaylist(guildId, playlistId);
    if (!playlist) return null;

    const { data, error } = await this.client
      .from('playlist_tracks')
      .update({ start_ms: startMs, end_ms: endMs })
      .eq('playlist_id', playlistId)
      .eq('id', playlistTrackId)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;

    const track = await this.getLibraryTrack(guildId, String(data.track_id));
    if (!track) return null;
    return {
      id: String(data.id),
      playlistId: String(data.playlist_id),
      trackId: String(data.track_id),
      position: Number(data.position),
      startMs: data.start_ms !== null && data.start_ms !== undefined ? Number(data.start_ms) : null,
      endMs: data.end_ms !== null && data.end_ms !== undefined ? Number(data.end_ms) : null,
      track,
    };
  }

  async removePlaylistTrack(
    guildId: string,
    playlistId: string,
    playlistTrackId: string
  ): Promise<boolean> {
    const playlist = await this.getPlaylist(guildId, playlistId);
    if (!playlist) return false;

    const { data, error } = await this.client
      .from('playlist_tracks')
      .delete()
      .eq('playlist_id', playlistId)
      .eq('id', playlistTrackId)
      .select('id');
    if (error) throw error;
    if (!data || data.length === 0) return false;

    const remaining = playlist.tracks.filter((t) => t.id !== playlistTrackId);
    for (let i = 0; i < remaining.length; i += 1) {
      await this.client
        .from('playlist_tracks')
        .update({ position: i })
        .eq('id', remaining[i].id);
    }
    return true;
  }

  async reorderPlaylistTracks(
    guildId: string,
    playlistId: string,
    orderedPlaylistTrackIds: string[]
  ): Promise<Playlist | null> {
    const playlist = await this.getPlaylist(guildId, playlistId);
    if (!playlist) return null;

    const byId = new Map(playlist.tracks.map((t) => [t.id, t]));
    const reordered: PlaylistTrack[] = [];
    const seen = new Set<string>();

    for (const id of orderedPlaylistTrackIds) {
      const found = byId.get(id);
      if (found && !seen.has(id)) {
        seen.add(id);
        reordered.push(found);
      }
    }
    for (const item of playlist.tracks) {
      if (!seen.has(item.id)) reordered.push(item);
    }

    for (let i = 0; i < reordered.length; i += 1) {
      await this.client
        .from('playlist_tracks')
        .update({ position: i })
        .eq('id', reordered[i].id);
    }

    return this.getPlaylist(guildId, playlistId);
  }

  async pushHistory(guildId: string, track: PlaybackHistoryEntry['track']): Promise<void> {
    const { error } = await this.client.from('playback_history').insert({
      guild_id: guildId,
      track_payload: track,
    });
    if (error) throw error;
  }

  async popHistory(guildId: string): Promise<PlaybackHistoryEntry | null> {
    const { data, error } = await this.client
      .from('playback_history')
      .select('*')
      .eq('guild_id', guildId)
      .order('played_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;

    await this.client.from('playback_history').delete().eq('id', String(data.id));
    return {
      id: String(data.id),
      guildId: String(data.guild_id),
      track: data.track_payload as PlaybackHistoryEntry['track'],
      playedAt: String(data.played_at),
    };
  }

  async getHistory(guildId: string, limit = 25): Promise<PlaybackHistoryEntry[]> {
    const { data, error } = await this.client
      .from('playback_history')
      .select('*')
      .eq('guild_id', guildId)
      .order('played_at', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return (data ?? []).map((row) => ({
      id: String(row.id),
      guildId: String(row.guild_id),
      track: row.track_payload as PlaybackHistoryEntry['track'],
      playedAt: String(row.played_at),
    }));
  }

  async getHistoryCount(guildId: string): Promise<number> {
    const { count, error } = await this.client
      .from('playback_history')
      .select('id', { count: 'exact', head: true })
      .eq('guild_id', guildId);
    if (error) throw error;
    return count ?? 0;
  }

  async getPlayerSnapshot(guildId: string): Promise<PlayerSnapshotRecord | null> {
    const { data, error } = await this.client
      .from('guild_player_snapshots')
      .select('*')
      .eq('guild_id', guildId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return {
      guildId: String(data.guild_id),
      currentQueueItemId: (data.current_queue_item_id as string | null) ?? null,
      status: data.status as PlayerSnapshotRecord['status'],
      positionMs: Number(data.position_ms ?? 0),
      voiceChannelId: (data.voice_channel_id as string | null) ?? null,
      voiceChannelName: (data.voice_channel_name as string | null) ?? null,
      revision: Number(data.revision ?? 0),
      updatedAt: String(data.updated_at),
    };
  }

  async upsertPlayerSnapshot(snapshot: Omit<PlayerSnapshotRecord, 'updatedAt'>): Promise<void> {
    const { error } = await this.client.from('guild_player_snapshots').upsert(
      {
        guild_id: snapshot.guildId,
        current_queue_item_id: snapshot.currentQueueItemId,
        status: snapshot.status,
        position_ms: snapshot.positionMs,
        voice_channel_id: snapshot.voiceChannelId,
        voice_channel_name: snapshot.voiceChannelName,
        revision: snapshot.revision,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'guild_id' }
    );
    if (error) throw error;
  }
}
