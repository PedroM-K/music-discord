import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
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
    guildName: String(row.guild_name),
    volume: Number(row.volume),
    repeatMode: row.repeat_mode as GuildSettings['repeatMode'],
    shuffle: Boolean(row.shuffle),
    autoplay: Boolean(row.autoplay),
    audioFilter: (row.audio_filter as GuildSettings['audioFilter']) ?? 'off',
    stay247: Boolean(row.stay_247),
    inactivityTimeoutMs: Number(row.inactivity_timeout_ms),
    recoverQueueOnRestart: Boolean(row.recover_queue_on_restart),
    updatedAt: String(row.updated_at),
  };
}

function mapLibraryTrack(row: Record<string, unknown>, playlistIds?: string[]): LibraryTrack {
  return {
    id: String(row.id),
    guildId: String(row.guild_id),
    title: String(row.title),
    artist: String(row.artist),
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
    artist: String(row.artist),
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

export class SqliteRepository implements DataRepository {
  private readonly db: DatabaseSync;
  private readonly defaultInactivityMs: number;

  constructor(sqlitePath: string, defaultInactivityMs = 300000) {
    if (sqlitePath !== ':memory:') {
      fs.mkdirSync(path.dirname(sqlitePath), { recursive: true });
    }
    this.db = new DatabaseSync(sqlitePath);
    this.defaultInactivityMs = defaultInactivityMs;
    this.migrate();
  }

  close(): void {
    this.db.close();
  }

  private migrate(): void {
    this.db.exec(`
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS guild_settings (
        guild_id TEXT PRIMARY KEY,
        guild_name TEXT NOT NULL DEFAULT 'Servidor Discord',
        volume INTEGER NOT NULL DEFAULT 80,
        repeat_mode TEXT NOT NULL DEFAULT 'off',
        shuffle INTEGER NOT NULL DEFAULT 0,
        autoplay INTEGER NOT NULL DEFAULT 0,
        audio_filter TEXT NOT NULL DEFAULT 'off',
        stay_247 INTEGER NOT NULL DEFAULT 0,
        inactivity_timeout_ms INTEGER NOT NULL DEFAULT 300000,
        recover_queue_on_restart INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS library_tracks (
        id TEXT PRIMARY KEY,
        guild_id TEXT NOT NULL,
        title TEXT NOT NULL,
        artist TEXT NOT NULL DEFAULT 'Desconhecido',
        cover_url TEXT,
        duration_ms INTEGER,
        source TEXT NOT NULL,
        storage_kind TEXT NOT NULL,
        external_url TEXT,
        storage_path TEXT,
        mime_type TEXT,
        file_size_bytes INTEGER,
        playable INTEGER NOT NULL DEFAULT 1,
        compliance_note TEXT,
        default_start_ms INTEGER,
        default_end_ms INTEGER,
        is_favorite INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        added_by_user_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS queue_items (
        id TEXT PRIMARY KEY,
        guild_id TEXT NOT NULL,
        track_id TEXT REFERENCES library_tracks(id) ON DELETE SET NULL,
        title TEXT NOT NULL,
        artist TEXT NOT NULL DEFAULT 'Desconhecido',
        cover_url TEXT,
        duration_ms INTEGER,
        source TEXT NOT NULL,
        storage_kind TEXT NOT NULL,
        source_url TEXT,
        storage_path TEXT,
        start_ms INTEGER,
        end_ms INTEGER,
        position INTEGER NOT NULL,
        requested_by_user_id TEXT NOT NULL,
        requested_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS playlists (
        id TEXT PRIMARY KEY,
        guild_id TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT,
        repeat_mode TEXT NOT NULL DEFAULT 'off',
        shuffle INTEGER NOT NULL DEFAULT 0,
        created_by_user_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS playlist_tracks (
        id TEXT PRIMARY KEY,
        playlist_id TEXT NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
        track_id TEXT NOT NULL REFERENCES library_tracks(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        start_ms INTEGER,
        end_ms INTEGER,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS playback_history (
        id TEXT PRIMARY KEY,
        guild_id TEXT NOT NULL,
        track_payload TEXT NOT NULL,
        played_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS guild_player_snapshots (
        guild_id TEXT PRIMARY KEY,
        current_queue_item_id TEXT,
        status TEXT NOT NULL DEFAULT 'idle',
        position_ms INTEGER NOT NULL DEFAULT 0,
        voice_channel_id TEXT,
        voice_channel_name TEXT,
        revision INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      );
    `);
    for (const ddl of [
      "ALTER TABLE guild_settings ADD COLUMN audio_filter TEXT NOT NULL DEFAULT 'off'",
      'ALTER TABLE guild_settings ADD COLUMN stay_247 INTEGER NOT NULL DEFAULT 0',
      'ALTER TABLE library_tracks ADD COLUMN is_favorite INTEGER NOT NULL DEFAULT 0',
      'ALTER TABLE library_tracks ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0',
    ]) {
      try {
        this.db.exec(ddl);
      } catch {
        // column already exists
      }
    }
  }

  async getGuildSettings(guildId: string): Promise<GuildSettings> {
    const row = this.db
      .prepare('SELECT * FROM guild_settings WHERE guild_id = ?')
      .get(guildId) as Record<string, unknown> | undefined;
    if (row) return mapSettings(row);

    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO guild_settings (guild_id, guild_name, volume, repeat_mode, shuffle, autoplay, inactivity_timeout_ms, recover_queue_on_restart, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(guildId, 'Servidor Discord', 80, 'off', 0, 0, this.defaultInactivityMs, 1, now);
    const created = this.db
      .prepare('SELECT * FROM guild_settings WHERE guild_id = ?')
      .get(guildId) as Record<string, unknown>;
    return mapSettings(created);
  }

  async upsertGuildSettings(
    guildId: string,
    patch: Partial<Omit<GuildSettings, 'guildId' | 'updatedAt'>>
  ): Promise<GuildSettings> {
    const current = await this.getGuildSettings(guildId);
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE guild_settings
         SET guild_name = ?, volume = ?, repeat_mode = ?, shuffle = ?, autoplay = ?, audio_filter = ?, stay_247 = ?, inactivity_timeout_ms = ?, recover_queue_on_restart = ?, updated_at = ?
         WHERE guild_id = ?`
      )
      .run(
        patch.guildName ?? current.guildName,
        patch.volume ?? current.volume,
        patch.repeatMode ?? current.repeatMode,
        (patch.shuffle ?? current.shuffle) ? 1 : 0,
        (patch.autoplay ?? current.autoplay) ? 1 : 0,
        patch.audioFilter ?? current.audioFilter,
        (patch.stay247 ?? current.stay247) ? 1 : 0,
        patch.inactivityTimeoutMs ?? current.inactivityTimeoutMs,
        (patch.recoverQueueOnRestart ?? current.recoverQueueOnRestart) ? 1 : 0,
        now,
        guildId
      );
    return this.getGuildSettings(guildId);
  }

  async getQueue(guildId: string): Promise<QueueItem[]> {
    const rows = this.db
      .prepare('SELECT * FROM queue_items WHERE guild_id = ? ORDER BY position ASC')
      .all(guildId) as Record<string, unknown>[];
    return rows.map(mapQueueItem);
  }

  async getQueueItem(guildId: string, itemId: string): Promise<QueueItem | null> {
    const row = this.db
      .prepare('SELECT * FROM queue_items WHERE guild_id = ? AND id = ?')
      .get(guildId, itemId) as Record<string, unknown> | undefined;
    return row ? mapQueueItem(row) : null;
  }

  async addQueueItem(input: AddQueueItemInput): Promise<QueueItem> {
    const existing = await this.getQueue(input.guildId);
    let position = existing.length;

    if (input.insertAtFront && existing.length > 0) {
      position = 0;
      const stmt = this.db.prepare('UPDATE queue_items SET position = ? WHERE id = ?');
      for (let i = 0; i < existing.length; i += 1) {
        stmt.run(i + 1, existing[i].id);
      }
    }

    const id = randomUUID();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO queue_items (id, guild_id, track_id, title, artist, cover_url, duration_ms, source, storage_kind, source_url, storage_path, start_ms, end_ms, position, requested_by_user_id, requested_by_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.guildId,
        input.trackId ?? null,
        input.title,
        input.artist,
        input.coverUrl ?? null,
        input.durationMs ?? null,
        input.source,
        input.storageKind,
        input.sourceUrl ?? null,
        input.storagePath ?? null,
        input.startMs ?? null,
        input.endMs ?? null,
        position,
        input.requestedByUserId,
        input.requestedByName,
        now
      );

    return (await this.getQueueItem(input.guildId, id))!;
  }

  async updateQueueItemClip(
    guildId: string,
    itemId: string,
    startMs: number | null,
    endMs: number | null
  ): Promise<QueueItem | null> {
    const res = this.db
      .prepare('UPDATE queue_items SET start_ms = ?, end_ms = ? WHERE guild_id = ? AND id = ?')
      .run(startMs, endMs, guildId, itemId);
    if (res.changes === 0) return null;
    return this.getQueueItem(guildId, itemId);
  }

  async removeQueueItem(guildId: string, itemId: string): Promise<boolean> {
    const res = this.db
      .prepare('DELETE FROM queue_items WHERE guild_id = ? AND id = ?')
      .run(guildId, itemId);
    if (res.changes === 0) return false;
    const remaining = await this.getQueue(guildId);
    const stmt = this.db.prepare('UPDATE queue_items SET position = ? WHERE id = ?');
    for (let i = 0; i < remaining.length; i += 1) {
      stmt.run(i, remaining[i].id);
    }
    return true;
  }

  async clearQueue(guildId: string): Promise<void> {
    this.db.prepare('DELETE FROM queue_items WHERE guild_id = ?').run(guildId);
  }

  async reorderQueue(guildId: string, orderedIds: string[]): Promise<QueueItem[]> {
    const existing = await this.getQueue(guildId);
    const byId = new Map(existing.map((i) => [i.id, i]));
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
      if (!seen.has(item.id)) reordered.push(item);
    }

    const stmt = this.db.prepare('UPDATE queue_items SET position = ? WHERE guild_id = ? AND id = ?');
    for (let i = 0; i < reordered.length; i += 1) {
      stmt.run(i, guildId, reordered[i].id);
    }
    return this.getQueue(guildId);
  }

  async replaceQueue(guildId: string, items: AddQueueItemInput[]): Promise<QueueItem[]> {
    await this.clearQueue(guildId);
    const stmt = this.db.prepare(
      `INSERT INTO queue_items (id, guild_id, track_id, title, artist, cover_url, duration_ms, source, storage_kind, source_url, storage_path, start_ms, end_ms, position, requested_by_user_id, requested_by_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const now = new Date().toISOString();
    for (let idx = 0; idx < items.length; idx += 1) {
      const item = items[idx];
      stmt.run(
        randomUUID(),
        guildId,
        item.trackId ?? null,
        item.title,
        item.artist,
        item.coverUrl ?? null,
        item.durationMs ?? null,
        item.source,
        item.storageKind,
        item.sourceUrl ?? null,
        item.storagePath ?? null,
        item.startMs ?? null,
        item.endMs ?? null,
        idx,
        item.requestedByUserId,
        item.requestedByName,
        now
      );
    }
    return this.getQueue(guildId);
  }

  async getLibraryTracks(
    guildId: string,
    query?: string,
    sourceFilter?: string
  ): Promise<LibraryTrack[]> {
    let sql = 'SELECT * FROM library_tracks WHERE guild_id = ?';
    const params: string[] = [guildId];
    if (sourceFilter && sourceFilter !== 'all') {
      sql += ' AND source = ?';
      params.push(sourceFilter);
    }
    sql += ' ORDER BY sort_order ASC, created_at DESC';

    const rows = this.db.prepare(sql).all(...params) as Record<string, unknown>[];
    const playlistMap = new Map<string, string[]>();
    const ptRows = this.db
      .prepare(
        `SELECT pt.track_id, pt.playlist_id
         FROM playlist_tracks pt
         JOIN playlists p ON p.id = pt.playlist_id
         WHERE p.guild_id = ?`
      )
      .all(guildId) as Record<string, unknown>[];

    for (const r of ptRows) {
      const tid = String(r.track_id);
      const pid = String(r.playlist_id);
      const list = playlistMap.get(tid) ?? [];
      if (!list.includes(pid)) list.push(pid);
      playlistMap.set(tid, list);
    }

    let mapped = rows.map((r) => mapLibraryTrack(r, playlistMap.get(String(r.id)) ?? []));
    if (query && query.trim()) {
      const q = query.trim().toLowerCase();
      mapped = mapped.filter(
        (t) => t.title.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q)
      );
    }
    return mapped;
  }

  async getLibraryTrack(guildId: string, trackId: string): Promise<LibraryTrack | null> {
    const row = this.db
      .prepare('SELECT * FROM library_tracks WHERE guild_id = ? AND id = ?')
      .get(guildId, trackId) as Record<string, unknown> | undefined;
    return row ? mapLibraryTrack(row) : null;
  }

  async createLibraryTrack(input: CreateLibraryTrackInput): Promise<LibraryTrack> {
    const id = randomUUID();
    const now = new Date().toISOString();
    const minRow = this.db
      .prepare('SELECT MIN(sort_order) as min_order FROM library_tracks WHERE guild_id = ?')
      .get(input.guildId) as { min_order: number | null } | undefined;
    const nextOrder =
      minRow?.min_order !== undefined && minRow?.min_order !== null
        ? Number(minRow.min_order) - 1
        : 0;
    this.db
      .prepare(
        `INSERT INTO library_tracks (id, guild_id, title, artist, cover_url, duration_ms, source, storage_kind, external_url, storage_path, mime_type, file_size_bytes, playable, compliance_note, default_start_ms, default_end_ms, sort_order, added_by_user_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.guildId,
        input.title,
        input.artist,
        input.coverUrl ?? null,
        input.durationMs ?? null,
        input.source,
        input.storageKind,
        input.externalUrl ?? null,
        input.storagePath ?? null,
        input.mimeType ?? null,
        input.fileSizeBytes ?? null,
        input.playable ? 1 : 0,
        input.complianceNote ?? null,
        input.defaultStartMs ?? null,
        input.defaultEndMs ?? null,
        nextOrder,
        input.addedByUserId,
        now,
        now
      );
    return (await this.getLibraryTrack(input.guildId, id))!;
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
    const stmt = this.db.prepare(
      'UPDATE library_tracks SET sort_order = ? WHERE guild_id = ? AND id = ?'
    );
    for (let i = 0; i < reordered.length; i += 1) {
      stmt.run(i, guildId, reordered[i].id);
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
    const current = await this.getLibraryTrack(guildId, trackId);
    if (!current) return null;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE library_tracks
         SET title = ?, artist = ?, default_start_ms = ?, default_end_ms = ?, is_favorite = ?, updated_at = ?
         WHERE guild_id = ? AND id = ?`
      )
      .run(
        patch.title ?? current.title,
        patch.artist ?? current.artist,
        patch.defaultStartMs !== undefined ? patch.defaultStartMs : current.defaultStartMs,
        patch.defaultEndMs !== undefined ? patch.defaultEndMs : current.defaultEndMs,
        (patch.isFavorite ?? current.isFavorite) ? 1 : 0,
        now,
        guildId,
        trackId
      );
    return this.getLibraryTrack(guildId, trackId);
  }

  async deleteLibraryTrack(guildId: string, trackId: string): Promise<LibraryTrack | null> {
    const existing = await this.getLibraryTrack(guildId, trackId);
    if (!existing) return null;
    this.db
      .prepare('DELETE FROM library_tracks WHERE guild_id = ? AND id = ?')
      .run(guildId, trackId);
    return existing;
  }

  async getPlaylists(guildId: string): Promise<Playlist[]> {
    const rows = this.db
      .prepare('SELECT id FROM playlists WHERE guild_id = ? ORDER BY updated_at DESC')
      .all(guildId) as Record<string, unknown>[];
    const results: Playlist[] = [];
    for (const r of rows) {
      const p = await this.getPlaylist(guildId, String(r.id));
      if (p) results.push(p);
    }
    return results;
  }

  async getPlaylist(guildId: string, playlistId: string): Promise<Playlist | null> {
    const row = this.db
      .prepare('SELECT * FROM playlists WHERE guild_id = ? AND id = ?')
      .get(guildId, playlistId) as Record<string, unknown> | undefined;
    if (!row) return null;

    const ptRows = this.db
      .prepare('SELECT * FROM playlist_tracks WHERE playlist_id = ? ORDER BY position ASC')
      .all(playlistId) as Record<string, unknown>[];

    const tracks: PlaylistTrack[] = [];
    for (const pt of ptRows) {
      const track = await this.getLibraryTrack(guildId, String(pt.track_id));
      if (track) {
        tracks.push({
          id: String(pt.id),
          playlistId: String(pt.playlist_id),
          trackId: String(pt.track_id),
          position: Number(pt.position),
          startMs: pt.start_ms !== null && pt.start_ms !== undefined ? Number(pt.start_ms) : null,
          endMs: pt.end_ms !== null && pt.end_ms !== undefined ? Number(pt.end_ms) : null,
          track,
        });
      }
    }

    return {
      id: String(row.id),
      guildId: String(row.guild_id),
      name: String(row.name),
      description: (row.description as string | null) ?? null,
      repeatMode: row.repeat_mode as Playlist['repeatMode'],
      shuffle: Boolean(row.shuffle),
      createdByUserId: String(row.created_by_user_id),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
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
    const id = randomUUID();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO playlists (id, guild_id, name, description, repeat_mode, shuffle, created_by_user_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.guildId,
        input.name,
        input.description ?? null,
        input.repeatMode ?? 'off',
        input.shuffle ? 1 : 0,
        input.createdByUserId,
        now,
        now
      );
    return (await this.getPlaylist(input.guildId, id))!;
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
    const current = await this.getPlaylist(guildId, playlistId);
    if (!current) return null;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE playlists SET name = ?, description = ?, repeat_mode = ?, shuffle = ?, updated_at = ? WHERE guild_id = ? AND id = ?`
      )
      .run(
        patch.name ?? current.name,
        patch.description !== undefined ? patch.description : current.description,
        patch.repeatMode ?? current.repeatMode,
        (patch.shuffle ?? current.shuffle) ? 1 : 0,
        now,
        guildId,
        playlistId
      );
    return this.getPlaylist(guildId, playlistId);
  }

  async deletePlaylist(guildId: string, playlistId: string): Promise<boolean> {
    const res = this.db
      .prepare('DELETE FROM playlists WHERE guild_id = ? AND id = ?')
      .run(guildId, playlistId);
    return res.changes > 0;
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

    const id = randomUUID();
    const now = new Date().toISOString();
    const startMs = input.startMs !== undefined ? input.startMs : track.defaultStartMs;
    const endMs = input.endMs !== undefined ? input.endMs : track.defaultEndMs;

    this.db
      .prepare(
        `INSERT INTO playlist_tracks (id, playlist_id, track_id, position, start_ms, end_ms, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, input.playlistId, input.trackId, playlist.tracks.length, startMs ?? null, endMs ?? null, now);

    this.db
      .prepare('UPDATE playlists SET updated_at = ? WHERE id = ?')
      .run(now, input.playlistId);

    return {
      id,
      playlistId: input.playlistId,
      trackId: input.trackId,
      position: playlist.tracks.length,
      startMs: startMs ?? null,
      endMs: endMs ?? null,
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
    const res = this.db
      .prepare('UPDATE playlist_tracks SET start_ms = ?, end_ms = ? WHERE playlist_id = ? AND id = ?')
      .run(startMs, endMs, playlistId, playlistTrackId);
    if (res.changes === 0) return null;
    const updated = await this.getPlaylist(guildId, playlistId);
    return updated?.tracks.find((t) => t.id === playlistTrackId) ?? null;
  }

  async removePlaylistTrack(
    guildId: string,
    playlistId: string,
    playlistTrackId: string
  ): Promise<boolean> {
    const playlist = await this.getPlaylist(guildId, playlistId);
    if (!playlist) return false;
    const res = this.db
      .prepare('DELETE FROM playlist_tracks WHERE playlist_id = ? AND id = ?')
      .run(playlistId, playlistTrackId);
    if (res.changes === 0) return false;
    const remaining = playlist.tracks.filter((t) => t.id !== playlistTrackId);
    const stmt = this.db.prepare('UPDATE playlist_tracks SET position = ? WHERE id = ?');
    for (let i = 0; i < remaining.length; i += 1) {
      stmt.run(i, remaining[i].id);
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
    const stmt = this.db.prepare('UPDATE playlist_tracks SET position = ? WHERE id = ?');
    for (let i = 0; i < reordered.length; i += 1) {
      stmt.run(i, reordered[i].id);
    }
    return this.getPlaylist(guildId, playlistId);
  }

  async pushHistory(guildId: string, track: PlaybackHistoryEntry['track']): Promise<void> {
    this.db
      .prepare('INSERT INTO playback_history (id, guild_id, track_payload, played_at) VALUES (?, ?, ?, ?)')
      .run(randomUUID(), guildId, JSON.stringify(track), new Date().toISOString());
  }

  async popHistory(guildId: string): Promise<PlaybackHistoryEntry | null> {
    const row = this.db
      .prepare('SELECT * FROM playback_history WHERE guild_id = ? ORDER BY played_at DESC LIMIT 1')
      .get(guildId) as Record<string, unknown> | undefined;
    if (!row) return null;
    this.db.prepare('DELETE FROM playback_history WHERE id = ?').run(String(row.id));
    return {
      id: String(row.id),
      guildId: String(row.guild_id),
      track: JSON.parse(String(row.track_payload)) as PlaybackHistoryEntry['track'],
      playedAt: String(row.played_at),
    };
  }

  async getHistory(guildId: string, limit = 25): Promise<PlaybackHistoryEntry[]> {
    const rows = this.db
      .prepare('SELECT * FROM playback_history WHERE guild_id = ? ORDER BY played_at DESC LIMIT ?')
      .all(guildId, limit) as Record<string, unknown>[];
    return rows.map((row) => ({
      id: String(row.id),
      guildId: String(row.guild_id),
      track: JSON.parse(String(row.track_payload)) as PlaybackHistoryEntry['track'],
      playedAt: String(row.played_at),
    }));
  }

  async getHistoryCount(guildId: string): Promise<number> {
    const row = this.db
      .prepare('SELECT COUNT(*) as total FROM playback_history WHERE guild_id = ?')
      .get(guildId) as { total: number };
    return Number(row.total ?? 0);
  }

  async getPlayerSnapshot(guildId: string): Promise<PlayerSnapshotRecord | null> {
    const row = this.db
      .prepare('SELECT * FROM guild_player_snapshots WHERE guild_id = ?')
      .get(guildId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      guildId: String(row.guild_id),
      currentQueueItemId: (row.current_queue_item_id as string | null) ?? null,
      status: row.status as PlayerSnapshotRecord['status'],
      positionMs: Number(row.position_ms ?? 0),
      voiceChannelId: (row.voice_channel_id as string | null) ?? null,
      voiceChannelName: (row.voice_channel_name as string | null) ?? null,
      revision: Number(row.revision ?? 0),
      updatedAt: String(row.updated_at),
    };
  }

  async upsertPlayerSnapshot(snapshot: Omit<PlayerSnapshotRecord, 'updatedAt'>): Promise<void> {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO guild_player_snapshots (guild_id, current_queue_item_id, status, position_ms, voice_channel_id, voice_channel_name, revision, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(guild_id) DO UPDATE SET
           current_queue_item_id = excluded.current_queue_item_id,
           status = excluded.status,
           position_ms = excluded.position_ms,
           voice_channel_id = excluded.voice_channel_id,
           voice_channel_name = excluded.voice_channel_name,
           revision = excluded.revision,
           updated_at = excluded.updated_at`
      )
      .run(
        snapshot.guildId,
        snapshot.currentQueueItemId,
        snapshot.status,
        snapshot.positionMs,
        snapshot.voiceChannelId,
        snapshot.voiceChannelName,
        snapshot.revision,
        now
      );
  }
}
