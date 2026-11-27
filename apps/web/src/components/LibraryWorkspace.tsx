import { useCallback, useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Clock,
  Disc3,
  Edit3,
  FileText,
  HardDrive,
  Heart,
  Infinity as InfinityIcon,
  Link2,
  ListMusic,
  ListPlus,
  Pause,
  Play,
  Plus,
  Radio,
  Repeat,
  Repeat1,
  Scissors,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Square,
  Trash2,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  formatTimestamp,
  type AudioFilter,
  type GuildRuntimeState,
  type LibraryTrack,
  type LyricsResult,
  type PlaybackHistoryEntry,
  type Playlist,
  type PlaylistTrack,
  type RepeatMode,
} from '@music-discord/shared';
import { api } from '../lib/api';
import { ClipRangeModal } from './ClipRangeModal';

interface LibraryWorkspaceProps {
  guildId: string;
  state: GuildRuntimeState;
  displayPositionMs: number;
  onStateChange: (state: GuildRuntimeState) => void;
  onNotify: (msg: string, isError?: boolean) => void;
  onGoAddMusic: () => void;
}

const FILTER_OPTIONS: Array<{ id: AudioFilter; label: string }> = [
  { id: 'off', label: 'Normal' },
  { id: 'bassboost', label: 'Bass Boost' },
  { id: 'nightcore', label: 'Nightcore' },
  { id: 'vaporwave', label: 'Vaporwave' },
  { id: '8d', label: '8D' },
  { id: 'karaoke', label: 'Karaoke' },
];

function formatUptime(ms: number): string {
  if (!ms || ms <= 0) return '0m';
  const totalSec = Math.floor(ms / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

function isPlayableTrack(track: LibraryTrack): boolean {
  return (
    track.playable ||
    track.source === 'youtube' ||
    track.source === 'youtube_music' ||
    track.source === 'soundcloud'
  );
}

export function LibraryWorkspace({
  guildId,
  state,
  displayPositionMs,
  onStateChange,
  onNotify,
  onGoAddMusic,
}: LibraryWorkspaceProps) {
  // Player states
  const [busy, setBusy] = useState(false);
  const [showLyrics, setShowLyrics] = useState(false);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [lyrics, setLyrics] = useState<LyricsResult | null>(null);
  const [showUpNext, setShowUpNext] = useState(false);

  // Library & Playlists states
  const [tracks, setTracks] = useState<LibraryTrack[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [history, setHistory] = useState<PlaybackHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const [activeCollection, setActiveCollection] = useState<'all' | 'favorites' | 'history' | string>(
    'all'
  );
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [kindFilter, setKindFilter] = useState<'all' | 'stored_file' | 'external_reference'>('all');

  // Playlist creation & editing
  const [showCreatePlaylist, setShowCreatePlaylist] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [renamingPlaylist, setRenamingPlaylist] = useState(false);
  const [renameText, setRenameText] = useState('');
  const [addTrackId, setAddTrackId] = useState('');

  // Track modals
  const [editingClipTrack, setEditingClipTrack] = useState<LibraryTrack | null>(null);
  const [editingClipPt, setEditingClipPt] = useState<{
    playlistId: string;
    pt: PlaylistTrack;
  } | null>(null);
  const [editingMeta, setEditingMeta] = useState<LibraryTrack | null>(null);
  const [metaTitle, setMetaTitle] = useState('');
  const [metaArtist, setMetaArtist] = useState('');
  const [playlistTargetTrack, setPlaylistTargetTrack] = useState<LibraryTrack | null>(null);
  const [selectedPlaylistModalId, setSelectedPlaylistModalId] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [libRes, plRes, histRes] = await Promise.all([
        api.getLibrary(guildId, search || undefined, sourceFilter),
        api.getPlaylists(guildId),
        api.getHistory(guildId),
      ]);
      setTracks(libRes.tracks);
      setPlaylists(plRes.playlists);
      setHistory(histRes.history);
      if (libRes.tracks[0] && !addTrackId) {
        setAddTrackId(libRes.tracks[0].id);
      }
      if (plRes.playlists[0] && !selectedPlaylistModalId) {
        setSelectedPlaylistModalId(plRes.playlists[0].id);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao carregar biblioteca.', true);
    } finally {
      setLoading(false);
    }
  }, [guildId, search, sourceFilter, onNotify, addTrackId, selectedPlaylistModalId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (activeCollection === 'history') {
      api
        .getHistory(guildId)
        .then((res) => setHistory(res.history))
        .catch(() => {});
    }
  }, [guildId, activeCollection, state.currentTrack?.id]);

  // Player computed values
  const track = state.currentTrack;
  const startMs = track?.startMs ?? 0;
  const endMs = track?.endMs ?? track?.durationMs ?? null;
  const spanMs = endMs !== null ? Math.max(1, endMs - startMs) : null;
  const relativePosMs = Math.max(0, displayPositionMs - startMs);
  const progressPct =
    spanMs !== null ? Math.min(100, Math.max(0, (relativePosMs / spanMs) * 100)) : 0;

  async function runAction(fn: () => Promise<{ state: GuildRuntimeState }>) {
    setBusy(true);
    try {
      const res = await fn();
      onStateChange(res.state);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Falha na operação.', true);
    } finally {
      setBusy(false);
    }
  }

  function nextRepeatMode(current: RepeatMode): RepeatMode {
    if (current === 'off') return 'track';
    if (current === 'track') return 'queue';
    return 'off';
  }

  async function handleSeekClick(e: React.MouseEvent<HTMLDivElement>) {
    if (!track || spanMs === null || (state.status !== 'playing' && state.status !== 'paused')) {
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const targetMs = Math.round(startMs + ratio * spanMs);
    await runAction(() => api.seek(guildId, targetMs));
  }

  async function handleToggleLyrics() {
    if (showLyrics) {
      setShowLyrics(false);
      return;
    }
    if (!track) return;
    setShowLyrics(true);
    setLyricsLoading(true);
    try {
      const res = await api.getLyrics(track.title, track.artist);
      setLyrics(res.lyrics);
    } catch {
      setLyrics(null);
    } finally {
      setLyricsLoading(false);
    }
  }

  const filteredTracks = tracks.filter((t) => {
    if (kindFilter !== 'all' && t.storageKind !== kindFilter) return false;
    if (activeCollection === 'favorites' && !t.isFavorite) return false;
    return true;
  });

  const selectedPlaylist = activeCollection.startsWith('playlist:')
    ? (playlists.find((p) => `playlist:${p.id}` === activeCollection) ?? null)
    : null;

  const playlistNameMap = new Map(playlists.map((p) => [p.id, p.name]));

  async function handlePlayFromLibrary(startTrack?: LibraryTrack, shuffle = false) {
    const playable = filteredTracks.filter(isPlayableTrack);
    if (playable.length === 0) {
      onNotify('Nenhuma música reproduzível nesta lista.', true);
      return;
    }
    try {
      const res = await api.playLibraryTracks(guildId, {
        trackIds: playable.map((t) => t.id),
        startTrackId: startTrack?.id,
        shuffle,
      });
      onStateChange(res.state);
      onNotify(
        startTrack
          ? `Reproduzindo "${startTrack.title}".`
          : `Reproduzindo ${res.enqueuedCount} música(s) da biblioteca.`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao iniciar reprodução.', true);
    }
  }

  async function handleCreatePlaylist(e: React.FormEvent) {
    e.preventDefault();
    if (!newPlaylistName.trim()) return;
    try {
      const res = await api.createPlaylist(guildId, { name: newPlaylistName.trim() });
      setNewPlaylistName('');
      setShowCreatePlaylist(false);
      setActiveCollection(`playlist:${res.playlist.id}`);
      onNotify(`Playlist "${res.playlist.name}" criada.`);
      void loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao criar playlist.', true);
    }
  }

  async function movePlaylistTrack(playlist: Playlist, index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= playlist.tracks.length) return;
    const ids = playlist.tracks.map((t) => t.id);
    [ids[index], ids[target]] = [ids[target], ids[index]];
    try {
      const res = await api.reorderPlaylistTracks(guildId, playlist.id, ids);
      setPlaylists((prev) => prev.map((p) => (p.id === playlist.id ? res.playlist : p)));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao reordenar playlist.', true);
    }
  }

  return (
    <div className="space-y-6">
      {/* 1. VISÃO GERAL (STATUS DO BOT & SERVIDOR) */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-md border border-zinc-800/90 bg-[#13151a] px-3.5 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
            Status do Bot
          </div>
          <div className="mt-1 flex items-center gap-2 text-sm font-medium text-zinc-100">
            <span
              className={`h-2 w-2 rounded-full ${
                state.botOnline ? 'bg-emerald-500' : 'bg-red-500'
              }`}
            />
            {state.botOnline ? 'Online' : 'Offline'}
          </div>
        </div>

        <div className="rounded-md border border-zinc-800/90 bg-[#13151a] px-3.5 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
            Servidor
          </div>
          <div className="mt-1 truncate text-sm font-medium text-zinc-100">{state.guildName}</div>
        </div>

        <div className="rounded-md border border-zinc-800/90 bg-[#13151a] px-3.5 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
            Canal de Voz
          </div>
          <div className="mt-1 truncate text-sm font-medium text-zinc-100">
            {state.connectedVoiceChannelName || 'Desconectado'}
          </div>
        </div>

        <div className="rounded-md border border-zinc-800/90 bg-[#13151a] px-3.5 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
            Volume
          </div>
          <div className="mt-1 font-mono text-sm font-medium tabular-nums text-zinc-100">
            {state.volume}%
          </div>
        </div>

        <div className="rounded-md border border-zinc-800/90 bg-[#13151a] px-3.5 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
            Biblioteca
          </div>
          <div className="mt-1 font-mono text-sm font-medium tabular-nums text-zinc-100">
            {tracks.length} {tracks.length === 1 ? 'música' : 'músicas'}
          </div>
        </div>

        <div className="rounded-md border border-zinc-800/90 bg-[#13151a] px-3.5 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
            Atividade
          </div>
          <div className="mt-1 font-mono text-sm font-medium tabular-nums text-zinc-100">
            {state.botOnline ? formatUptime(state.uptimeMs) : '—'}
          </div>
        </div>
      </div>

      {/* 2. PLAYER PRINCIPAL INTEGRADO */}
      <div className="rounded-lg border border-zinc-800 bg-[#13151a] p-5 sm:p-6 space-y-5">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center">
          <div className="h-28 w-28 shrink-0 overflow-hidden rounded-md border border-zinc-800 bg-[#0c0d10] flex items-center justify-center">
            {track?.coverUrl ? (
              <img src={track.coverUrl} alt={track.title} className="h-full w-full object-cover" />
            ) : (
              <Disc3
                className={`h-11 w-11 text-zinc-600 ${
                  state.status === 'playing' ? 'animate-spin' : ''
                }`}
                style={{ animationDuration: '6s' }}
              />
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-zinc-400">
                  <span>
                    {state.status === 'playing'
                      ? 'Reproduzindo'
                      : state.status === 'paused'
                        ? 'Pausado'
                        : state.status === 'buffering'
                          ? 'Carregando'
                          : 'Aguardando'}
                  </span>
                  {track && (
                    <span className="rounded border border-zinc-700 bg-zinc-800/70 px-1.5 py-0.5 text-[10px] text-zinc-300">
                      {track.storageKind === 'stored_file'
                        ? 'Arquivo Armazenado'
                        : track.source.toUpperCase()}
                    </span>
                  )}
                </div>
                <h2 className="mt-1 truncate text-xl font-semibold text-zinc-50">
                  {track ? track.title : 'Escolha uma música na Biblioteca abaixo'}
                </h2>
                <p className="truncate text-sm text-zinc-400">
                  {track ? track.artist : 'Clique em Play em qualquer faixa ou playlist para começar'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {track && (track.startMs !== null || track.endMs !== null) && (
                  <div className="flex items-center gap-1.5 rounded border border-blue-900/60 bg-blue-950/30 px-2.5 py-1 font-mono text-xs text-blue-300">
                    <Scissors className="h-3.5 w-3.5" />
                    <span>
                      Trecho: {formatTimestamp(track.startMs ?? 0, true)} →{' '}
                      {track.endMs !== null ? formatTimestamp(track.endMs, true) : 'fim'}
                    </span>
                  </div>
                )}
                {track && (
                  <button
                    type="button"
                    onClick={handleToggleLyrics}
                    className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-xs font-medium transition-colors ${
                      showLyrics
                        ? 'border-blue-600 bg-blue-600/20 text-blue-300'
                        : 'border-zinc-700 bg-[#0c0d10] text-zinc-300 hover:bg-zinc-800'
                    }`}
                  >
                    <FileText className="h-3.5 w-3.5" />
                    Letra
                  </button>
                )}
                {state.queue.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowUpNext((v) => !v)}
                    className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-[#0c0d10] px-2.5 py-1 text-xs text-zinc-300 hover:bg-zinc-800"
                  >
                    <span>Em sequência ({state.queue.length})</span>
                    {showUpNext ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>
                )}
              </div>
            </div>

            {/* Interactive Seek Progress Bar */}
            <div className="space-y-1.5">
              <div
                onClick={handleSeekClick}
                title={
                  spanMs !== null
                    ? 'Clique na barra para avançar ou retroceder na faixa'
                    : undefined
                }
                className={`group relative h-2.5 w-full overflow-hidden rounded-full bg-zinc-800 ${
                  spanMs !== null && (state.status === 'playing' || state.status === 'paused')
                    ? 'cursor-pointer'
                    : ''
                }`}
              >
                <div
                  className="h-full bg-blue-500 transition-[width] duration-200 group-hover:bg-blue-400"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <div className="flex items-center justify-between font-mono text-xs tabular-nums text-zinc-400">
                <span>{formatTimestamp(displayPositionMs)}</span>
                <span>
                  {endMs !== null
                    ? formatTimestamp(endMs)
                    : track?.durationMs
                      ? formatTimestamp(track.durationMs)
                      : '--:--'}
                </span>
              </div>
            </div>

            {/* Transport & Gradual Volume */}
            <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction(() => api.updateSettings(guildId, { shuffle: !state.shuffle }))
                  }
                  title="Modo aleatório"
                  className={`rounded-md border p-2 transition-colors ${
                    state.shuffle
                      ? 'border-blue-600 bg-blue-600/20 text-blue-300'
                      : 'border-zinc-800 bg-[#0c0d10] text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  <Shuffle className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  disabled={busy || !state.canGoPrevious}
                  onClick={() => runAction(() => api.previous(guildId))}
                  title="Música anterior"
                  className="rounded-md border border-zinc-800 bg-[#0c0d10] p-2 text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
                >
                  <SkipBack className="h-4 w-4" />
                </button>

                {state.status === 'playing' ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => runAction(() => api.pause(guildId))}
                    title="Pausar"
                    className="rounded-md bg-zinc-100 px-4 py-2 text-zinc-950 hover:bg-white transition-colors"
                  >
                    <Pause className="h-4 w-4 fill-current" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy || (state.queue.length === 0 && filteredTracks.length === 0)}
                    onClick={() => {
                      if (state.status === 'paused') {
                        void runAction(() => api.resume(guildId));
                      } else if (state.queue.length > 0) {
                        void runAction(() => api.play(guildId));
                      } else {
                        void handlePlayFromLibrary(undefined, state.shuffle);
                      }
                    }}
                    title="Reproduzir / Retomar"
                    className="rounded-md bg-blue-600 px-4 py-2 text-white hover:bg-blue-500 disabled:opacity-40 transition-colors"
                  >
                    <Play className="h-4 w-4 fill-current" />
                  </button>
                )}

                <button
                  type="button"
                  disabled={busy || state.queue.length === 0}
                  onClick={() => runAction(() => api.skip(guildId))}
                  title="Próxima música"
                  className="rounded-md border border-zinc-800 bg-[#0c0d10] p-2 text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
                >
                  <SkipForward className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => runAction(() => api.stop(guildId))}
                  title="Parar reprodução"
                  className="rounded-md border border-zinc-800 bg-[#0c0d10] p-2 text-zinc-300 hover:bg-zinc-800"
                >
                  <Square className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction(() =>
                      api.updateSettings(guildId, {
                        repeatMode: nextRepeatMode(state.repeatMode),
                      })
                    )
                  }
                  title="Alternar modo de loop"
                  className={`flex items-center gap-1.5 rounded-md border px-2.5 py-2 text-xs font-medium transition-colors ${
                    state.repeatMode !== 'off'
                      ? 'border-blue-600 bg-blue-600/20 text-blue-300'
                      : 'border-zinc-800 bg-[#0c0d10] text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {state.repeatMode === 'track' ? (
                    <Repeat1 className="h-4 w-4" />
                  ) : (
                    <Repeat className="h-4 w-4" />
                  )}
                  <span>
                    {state.repeatMode === 'off'
                      ? 'Loop: Off'
                      : state.repeatMode === 'track'
                        ? track?.endMs
                          ? 'Loop Trecho'
                          : 'Loop Música'
                        : 'Loop Lista'}
                  </span>
                </button>
              </div>

              {/* Gradual Volume Control */}
              <div className="flex items-center gap-2 rounded-md border border-zinc-800 bg-[#0c0d10] px-3 py-1.5">
                <button
                  type="button"
                  onClick={() => runAction(() => api.setVolume(guildId, { delta: -10 }))}
                  className="rounded px-1.5 py-0.5 font-mono text-[11px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                  title="Diminuir 10%"
                >
                  -10%
                </button>
                <button
                  type="button"
                  onClick={() => runAction(() => api.setVolume(guildId, { delta: -5 }))}
                  className="rounded px-1.5 py-0.5 font-mono text-[11px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                  title="Diminuir 5%"
                >
                  -5%
                </button>
                {state.volume === 0 ? (
                  <VolumeX className="h-4 w-4 text-zinc-500" />
                ) : state.volume < 60 ? (
                  <Volume1 className="h-4 w-4 text-zinc-300" />
                ) : (
                  <Volume2 className="h-4 w-4 text-zinc-300" />
                )}
                <input
                  type="range"
                  min={0}
                  max={150}
                  value={state.volume}
                  onChange={(e) => onStateChange({ ...state, volume: Number(e.target.value) })}
                  onMouseUp={(e) =>
                    runAction(() =>
                      api.setVolume(guildId, { volume: Number((e.target as HTMLInputElement).value) })
                    )
                  }
                  onTouchEnd={(e) =>
                    runAction(() =>
                      api.setVolume(guildId, { volume: Number((e.target as HTMLInputElement).value) })
                    )
                  }
                  className="w-24 accent-blue-500 cursor-pointer"
                />
                <span className="w-10 text-right font-mono text-xs tabular-nums text-zinc-200">
                  {state.volume}%
                </span>
                <button
                  type="button"
                  onClick={() => runAction(() => api.setVolume(guildId, { delta: 5 }))}
                  className="rounded px-1.5 py-0.5 font-mono text-[11px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                  title="Aumentar 5%"
                >
                  +5%
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Audio Filters + 24/7 + Autoplay bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800/80 pt-4">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Efeitos:
            </span>
            {FILTER_OPTIONS.map((f) => (
              <button
                key={f.id}
                type="button"
                disabled={busy}
                onClick={() =>
                  runAction(() => api.updateSettings(guildId, { audioFilter: f.id }))
                }
                className={`rounded border px-2.5 py-1 text-xs font-medium transition-colors ${
                  state.audioFilter === f.id
                    ? 'border-blue-600 bg-blue-600/20 text-blue-300'
                    : 'border-zinc-800 bg-[#0c0d10] text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                runAction(() => api.updateSettings(guildId, { autoplay: !state.autoplay }))
              }
              title="Toca faixas relacionadas automaticamente quando a lista terminar"
              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-xs font-medium transition-colors ${
                state.autoplay
                  ? 'border-emerald-700 bg-emerald-950/50 text-emerald-300'
                  : 'border-zinc-800 bg-[#0c0d10] text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Radio className="h-3.5 w-3.5" />
              Autoplay
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() =>
                runAction(() => api.updateSettings(guildId, { stay247: !state.stay247 }))
              }
              title="Mantém o bot no canal de voz mesmo sem reprodução"
              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-xs font-medium transition-colors ${
                state.stay247
                  ? 'border-emerald-700 bg-emerald-950/50 text-emerald-300'
                  : 'border-zinc-800 bg-[#0c0d10] text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <InfinityIcon className="h-3.5 w-3.5" />
              24/7
            </button>
          </div>
        </div>

        {/* Optional Up-Next Drawer */}
        {showUpNext && state.queue.length > 0 && (
          <div className="rounded-md border border-zinc-800 bg-[#0c0d10] p-3 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-zinc-300">
                Ordem de reprodução atual ({state.queue.length})
              </span>
              <button
                type="button"
                onClick={() => runAction(() => api.clearQueue(guildId))}
                className="text-red-400 hover:text-red-300"
              >
                Limpar
              </button>
            </div>
            <div className="max-h-48 overflow-y-auto divide-y divide-zinc-800/70">
              {state.queue.map((q, idx) => (
                <div key={q.id} className="flex items-center justify-between gap-2 py-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => runAction(() => api.play(guildId, q.id))}
                    className="min-w-0 flex-1 text-left truncate text-zinc-200 hover:text-blue-300"
                  >
                    <span className="font-mono text-zinc-500 mr-2">
                      {idx === 0 ? '▶' : `${idx + 1}.`}
                    </span>
                    {q.title}
                  </button>
                  <button
                    type="button"
                    onClick={() => runAction(() => api.removeQueueItem(guildId, q.id))}
                    className="text-zinc-500 hover:text-red-400 p-1"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Lyrics Panel */}
        {showLyrics && (
          <div className="rounded-md border border-zinc-800 bg-[#0c0d10] p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-200">
                Letra — {lyrics?.title || track?.title}
              </span>
              <span className="text-[11px] text-zinc-500">Fonte: LRCLIB</span>
            </div>
            {lyricsLoading ? (
              <p className="text-xs text-zinc-500">Buscando letra...</p>
            ) : lyrics?.found && lyrics.plainLyrics ? (
              <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap font-sans text-xs leading-relaxed text-zinc-300">
                {lyrics.plainLyrics}
              </pre>
            ) : (
              <p className="text-xs text-zinc-500">Letra não encontrada para esta faixa.</p>
            )}
          </div>
        )}

        {state.lastError && (
          <div className="rounded border border-amber-900/70 bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-300">
            {state.lastError}
          </div>
        )}
      </div>

      {/* 3. BIBLIOTECA MUSICAL + PLAYLISTS INTEGRADAS */}
      <div className="space-y-4">
        {/* Collections / Playlists Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveCollection('all')}
              className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                activeCollection === 'all'
                  ? 'border-blue-600 bg-blue-600/20 text-blue-200'
                  : 'border-zinc-800 bg-[#13151a] text-zinc-300 hover:bg-zinc-800'
              }`}
            >
              Todas as músicas ({tracks.length})
            </button>

            <button
              type="button"
              onClick={() => setActiveCollection('favorites')}
              className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                activeCollection === 'favorites'
                  ? 'border-rose-700 bg-rose-950/50 text-rose-200'
                  : 'border-zinc-800 bg-[#13151a] text-zinc-300 hover:bg-zinc-800'
              }`}
            >
              <Heart className="h-3.5 w-3.5 text-rose-400" />
              Favoritas ({tracks.filter((t) => t.isFavorite).length})
            </button>

            <button
              type="button"
              onClick={() => setActiveCollection('history')}
              className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                activeCollection === 'history'
                  ? 'border-blue-600 bg-blue-600/20 text-blue-200'
                  : 'border-zinc-800 bg-[#13151a] text-zinc-300 hover:bg-zinc-800'
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              Histórico
            </button>

            {playlists.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setActiveCollection(`playlist:${p.id}`);
                  setRenamingPlaylist(false);
                }}
                className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                  activeCollection === `playlist:${p.id}`
                    ? 'border-blue-600 bg-blue-600/20 text-blue-200'
                    : 'border-zinc-800 bg-[#13151a] text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                <ListMusic className="h-3.5 w-3.5 text-zinc-400" />
                {p.name} ({p.tracks.length})
              </button>
            ))}

            <button
              type="button"
              onClick={() => setShowCreatePlaylist((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md border border-dashed border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:border-zinc-500 hover:text-zinc-100"
            >
              <Plus className="h-3.5 w-3.5" />
              Nova Playlist
            </button>
          </div>

          <button
            type="button"
            onClick={onGoAddMusic}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500"
          >
            <Plus className="h-3.5 w-3.5" />
            Adicionar Música
          </button>
        </div>

        {/* Inline New Playlist Form */}
        {showCreatePlaylist && (
          <form
            onSubmit={handleCreatePlaylist}
            className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-800 bg-[#13151a] p-3.5"
          >
            <input
              type="text"
              value={newPlaylistName}
              onChange={(e) => setNewPlaylistName(e.target.value)}
              placeholder="Nome da nova playlist..."
              autoFocus
              className="min-w-[220px] flex-1 rounded border border-zinc-700 bg-[#0c0d10] px-3 py-1.5 text-sm text-zinc-100 focus:border-blue-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!newPlaylistName.trim()}
              className="rounded bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-40"
            >
              Criar Playlist
            </button>
            <button
              type="button"
              onClick={() => setShowCreatePlaylist(false)}
              className="rounded border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300"
            >
              Cancelar
            </button>
          </form>
        )}

        {/* VIEW A: Todas as músicas / Favoritas */}
        {(activeCollection === 'all' || activeCollection === 'favorites') && (
          <div className="space-y-3">
            <div className="grid gap-3 rounded-lg border border-zinc-800 bg-[#13151a] p-3.5 lg:grid-cols-[1fr_160px_180px_auto]">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filtrar músicas na biblioteca..."
                  className="w-full rounded border border-zinc-700 bg-[#0c0d10] py-1.5 pl-9 pr-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <select
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value)}
                className="rounded border border-zinc-700 bg-[#0c0d10] px-3 py-1.5 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none"
              >
                <option value="all">Todas as fontes</option>
                <option value="upload">Arquivo Enviado</option>
                <option value="youtube">YouTube</option>
                <option value="audius">Audius</option>
                <option value="soundcloud">SoundCloud</option>
                <option value="direct_url">URL Direta</option>
                <option value="spotify">Spotify (Ref.)</option>
              </select>

              <select
                value={kindFilter}
                onChange={(e) =>
                  setKindFilter(e.target.value as 'all' | 'stored_file' | 'external_reference')
                }
                className="rounded border border-zinc-700 bg-[#0c0d10] px-3 py-1.5 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none"
              >
                <option value="all">Todos os tipos</option>
                <option value="stored_file">Arquivos armazenados</option>
                <option value="external_reference">Referências externas</option>
              </select>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={filteredTracks.filter(isPlayableTrack).length === 0}
                  onClick={() => handlePlayFromLibrary(undefined, false)}
                  className="inline-flex items-center gap-1.5 rounded bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-40"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  Tocar tudo
                </button>
                <button
                  type="button"
                  disabled={filteredTracks.filter(isPlayableTrack).length === 0}
                  onClick={() => handlePlayFromLibrary(undefined, true)}
                  className="inline-flex items-center gap-1.5 rounded border border-zinc-700 bg-[#0c0d10] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
                >
                  <Shuffle className="h-3.5 w-3.5" />
                  Aleatório
                </button>
              </div>
            </div>

            {loading ? (
              <div className="rounded-lg border border-zinc-800 bg-[#13151a] p-8 text-center text-sm text-zinc-500">
                Carregando biblioteca...
              </div>
            ) : filteredTracks.length === 0 ? (
              <div className="rounded-lg border border-zinc-800 bg-[#13151a] p-10 text-center space-y-3">
                <p className="text-sm text-zinc-400">
                  {activeCollection === 'favorites'
                    ? 'Nenhuma música marcada como favorita.'
                    : 'Sua biblioteca está vazia. Adicione sua primeira música para dar play por aqui.'}
                </p>
                <button
                  type="button"
                  onClick={onGoAddMusic}
                  className="inline-flex items-center gap-1.5 rounded bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-500"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Adicionar Músicas
                </button>
              </div>
            ) : (
              <div className="divide-y divide-zinc-800/80 rounded-lg border border-zinc-800 bg-[#13151a]">
                {filteredTracks.map((item) => {
                  const isPlayingNow = state.currentTrack?.trackId === item.id;
                  const canPlay = isPlayableTrack(item);
                  return (
                    <div
                      key={item.id}
                      className={`flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between transition-colors ${
                        isPlayingNow ? 'bg-blue-950/20' : 'hover:bg-zinc-900/40'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-3.5">
                        {canPlay ? (
                          <button
                            type="button"
                            onClick={() => handlePlayFromLibrary(item, state.shuffle)}
                            title="Tocar esta música agora"
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-colors ${
                              isPlayingNow
                                ? 'border-blue-500 bg-blue-600 text-white'
                                : 'border-zinc-700 bg-[#0c0d10] text-zinc-200 hover:border-blue-500 hover:bg-blue-600 hover:text-white'
                            }`}
                          >
                            <Play className="h-4 w-4 fill-current ml-0.5" />
                          </button>
                        ) : (
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-zinc-800 bg-[#0c0d10] text-zinc-600">
                            <Link2 className="h-4 w-4" />
                          </div>
                        )}

                        {item.coverUrl ? (
                          <img
                            src={item.coverUrl}
                            alt={item.title}
                            className="h-11 w-11 shrink-0 rounded object-cover border border-zinc-800"
                          />
                        ) : (
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded border border-zinc-800 bg-[#0c0d10] text-zinc-500">
                            <Disc3 className="h-5 w-5" />
                          </div>
                        )}

                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-sm font-medium text-zinc-100">
                              {item.title}
                            </span>
                            {isPlayingNow && (
                              <span className="rounded bg-blue-600/20 px-1.5 py-0.5 text-[10px] font-medium text-blue-300">
                                Tocando
                              </span>
                            )}
                            <span
                              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                item.storageKind === 'stored_file'
                                  ? 'border border-emerald-900/70 bg-emerald-950/40 text-emerald-300'
                                  : 'border border-zinc-700 bg-zinc-800/70 text-zinc-300'
                              }`}
                            >
                              {item.storageKind === 'stored_file' ? (
                                <>
                                  <HardDrive className="h-2.5 w-2.5" /> Arquivo
                                </>
                              ) : (
                                item.source.toUpperCase()
                              )}
                            </span>
                          </div>

                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                            <span>{item.artist}</span>
                            <span>•</span>
                            <span className="font-mono">
                              {item.durationMs ? formatTimestamp(item.durationMs) : '--:--'}
                            </span>
                            {item.playlistIds && item.playlistIds.length > 0 && (
                              <>
                                <span>•</span>
                                <span className="text-zinc-300">
                                  {item.playlistIds
                                    .map((id) => playlistNameMap.get(id) ?? 'Playlist')
                                    .join(', ')}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await api.updateLibraryTrack(guildId, item.id, {
                                isFavorite: !item.isFavorite,
                              });
                              void loadData();
                            } catch (err) {
                              onNotify(
                                err instanceof Error ? err.message : 'Erro ao favoritar.',
                                true
                              );
                            }
                          }}
                          className={`rounded border p-1.5 transition-colors ${
                            item.isFavorite
                              ? 'border-rose-800 bg-rose-950/40 text-rose-400'
                              : 'border-zinc-800 bg-[#0c0d10] text-zinc-500 hover:text-rose-300'
                          }`}
                          title={item.isFavorite ? 'Remover dos favoritos' : 'Favoritar'}
                        >
                          <Heart className={`h-3.5 w-3.5 ${item.isFavorite ? 'fill-current' : ''}`} />
                        </button>

                        <button
                          type="button"
                          onClick={() => setEditingClipTrack(item)}
                          className={`inline-flex items-center gap-1 rounded border px-2 py-1 font-mono text-xs ${
                            item.defaultStartMs !== null || item.defaultEndMs !== null
                              ? 'border-blue-800 bg-blue-950/40 text-blue-300'
                              : 'border-zinc-700 bg-[#0c0d10] text-zinc-400 hover:text-zinc-200'
                          }`}
                          title="Definir início e término da música"
                        >
                          <Scissors className="h-3 w-3" />
                          {item.defaultStartMs !== null || item.defaultEndMs !== null
                            ? `${formatTimestamp(item.defaultStartMs ?? 0, true)} → ${
                                item.defaultEndMs !== null
                                  ? formatTimestamp(item.defaultEndMs, true)
                                  : 'fim'
                              }`
                            : 'Trecho'}
                        </button>

                        <button
                          type="button"
                          onClick={() => setPlaylistTargetTrack(item)}
                          className="rounded border border-zinc-700 bg-[#0c0d10] p-1.5 text-zinc-300 hover:bg-zinc-800"
                          title="Adicionar à playlist"
                        >
                          <ListPlus className="h-3.5 w-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setEditingMeta(item);
                            setMetaTitle(item.title);
                            setMetaArtist(item.artist);
                          }}
                          className="rounded border border-zinc-700 bg-[#0c0d10] p-1.5 text-zinc-300 hover:bg-zinc-800"
                          title="Editar metadados"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await api.deleteLibraryTrack(guildId, item.id);
                              onNotify(`"${item.title}" removida da biblioteca.`);
                              void loadData();
                            } catch (err) {
                              onNotify(err instanceof Error ? err.message : 'Erro ao excluir.', true);
                            }
                          }}
                          className="rounded border border-zinc-800 p-1.5 text-zinc-400 hover:border-red-900 hover:text-red-300"
                          title="Excluir faixa"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* VIEW B: Playlist Selecionada dentro da Biblioteca */}
        {selectedPlaylist && (
          <div className="space-y-4">
            <div className="rounded-lg border border-zinc-800 bg-[#13151a] p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  {renamingPlaylist ? (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!renameText.trim()) return;
                        const res = await api.updatePlaylist(guildId, selectedPlaylist.id, {
                          name: renameText.trim(),
                        });
                        setPlaylists((prev) =>
                          prev.map((p) => (p.id === selectedPlaylist.id ? res.playlist : p))
                        );
                        setRenamingPlaylist(false);
                        onNotify('Playlist renomeada.');
                      }}
                      className="flex items-center gap-2"
                    >
                      <input
                        type="text"
                        value={renameText}
                        onChange={(e) => setRenameText(e.target.value)}
                        className="rounded border border-zinc-700 bg-[#0c0d10] px-2.5 py-1 text-sm text-zinc-100"
                        autoFocus
                      />
                      <button
                        type="submit"
                        className="rounded bg-blue-600 px-2.5 py-1 text-xs text-white"
                      >
                        Salvar
                      </button>
                    </form>
                  ) : (
                    <div className="flex items-center gap-2">
                      <h3 className="text-lg font-semibold text-zinc-100">
                        {selectedPlaylist.name}
                      </h3>
                      <button
                        type="button"
                        onClick={() => {
                          setRenameText(selectedPlaylist.name);
                          setRenamingPlaylist(true);
                        }}
                        className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                        title="Renomear playlist"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                  <p className="mt-0.5 text-xs text-zinc-400">
                    {selectedPlaylist.tracks.length} faixa(s) nesta playlist
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={selectedPlaylist.tracks.length === 0}
                    onClick={async () => {
                      try {
                        const res = await api.playPlaylist(guildId, selectedPlaylist.id, {
                          shuffle: false,
                          replaceQueue: true,
                        });
                        onStateChange(res.state);
                        onNotify(
                          `Reproduzindo "${selectedPlaylist.name}" (${res.enqueuedCount} faixas).`
                        );
                      } catch (err) {
                        onNotify(err instanceof Error ? err.message : 'Erro ao reproduzir.', true);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-40"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    Reproduzir playlist
                  </button>

                  <button
                    type="button"
                    disabled={selectedPlaylist.tracks.length === 0}
                    onClick={async () => {
                      try {
                        const res = await api.playPlaylist(guildId, selectedPlaylist.id, {
                          shuffle: true,
                          replaceQueue: true,
                        });
                        onStateChange(res.state);
                        onNotify(`Reproduzindo "${selectedPlaylist.name}" em aleatório.`);
                      } catch (err) {
                        onNotify(err instanceof Error ? err.message : 'Erro ao reproduzir.', true);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded border border-zinc-700 bg-[#0c0d10] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                    Aleatório
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      const next =
                        selectedPlaylist.repeatMode === 'off'
                          ? 'queue'
                          : selectedPlaylist.repeatMode === 'queue'
                            ? 'track'
                            : 'off';
                      const res = await api.updatePlaylist(guildId, selectedPlaylist.id, {
                        repeatMode: next,
                      });
                      setPlaylists((prev) =>
                        prev.map((p) => (p.id === selectedPlaylist.id ? res.playlist : p))
                      );
                    }}
                    className={`inline-flex items-center gap-1.5 rounded border px-3 py-1.5 text-xs font-medium ${
                      selectedPlaylist.repeatMode !== 'off'
                        ? 'border-blue-600 bg-blue-600/20 text-blue-300'
                        : 'border-zinc-700 bg-[#0c0d10] text-zinc-300'
                    }`}
                  >
                    <Repeat className="h-3.5 w-3.5" />
                    {selectedPlaylist.repeatMode === 'off'
                      ? 'Loop: Off'
                      : selectedPlaylist.repeatMode === 'queue'
                        ? 'Loop Playlist'
                        : 'Loop Faixa'}
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      await api.deletePlaylist(guildId, selectedPlaylist.id);
                      setActiveCollection('all');
                      onNotify(`Playlist "${selectedPlaylist.name}" excluída.`);
                      void loadData();
                    }}
                    className="rounded border border-red-900/60 bg-red-950/30 p-1.5 text-red-300 hover:bg-red-950/60"
                    title="Excluir playlist"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Add from Library into this Playlist */}
              <div className="flex flex-wrap items-center gap-2 border-t border-zinc-800 pt-4">
                <select
                  value={addTrackId}
                  onChange={(e) => setAddTrackId(e.target.value)}
                  className="min-w-[220px] flex-1 rounded border border-zinc-700 bg-[#0c0d10] px-3 py-1.5 text-xs text-zinc-200"
                >
                  {tracks.length === 0 ? (
                    <option value="">Biblioteca vazia — adicione músicas primeiro</option>
                  ) : (
                    tracks.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title} — {t.artist}
                      </option>
                    ))
                  )}
                </select>
                <button
                  type="button"
                  disabled={!addTrackId}
                  onClick={async () => {
                    try {
                      const res = await api.addPlaylistTrack(guildId, selectedPlaylist.id, {
                        trackId: addTrackId,
                      });
                      setPlaylists((prev) =>
                        prev.map((p) => (p.id === selectedPlaylist.id ? res.playlist : p))
                      );
                      onNotify('Faixa adicionada à playlist.');
                    } catch (err) {
                      onNotify(err instanceof Error ? err.message : 'Erro ao adicionar.', true);
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-100 hover:bg-zinc-700 disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Adicionar da biblioteca
                </button>
              </div>
            </div>

            <div className="divide-y divide-zinc-800/80 rounded-lg border border-zinc-800 bg-[#13151a]">
              {selectedPlaylist.tracks.length === 0 ? (
                <div className="p-8 text-center text-xs text-zinc-500">
                  Esta playlist ainda não possui faixas.
                </div>
              ) : (
                selectedPlaylist.tracks.map((pt, idx) => (
                  <div
                    key={pt.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-zinc-900/40"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const res = await api.playLibraryTracks(guildId, {
                              trackIds: selectedPlaylist.tracks.map((x) => x.track.id),
                              startTrackId: pt.track.id,
                              shuffle: selectedPlaylist.shuffle,
                            });
                            onStateChange(res.state);
                            onNotify(`Reproduzindo "${pt.track.title}".`);
                          } catch (err) {
                            onNotify(err instanceof Error ? err.message : 'Erro ao tocar.', true);
                          }
                        }}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-zinc-700 bg-[#0c0d10] text-zinc-200 hover:border-blue-500 hover:bg-blue-600 hover:text-white"
                        title="Tocar a partir desta faixa"
                      >
                        <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
                      </button>
                      <span className="w-5 font-mono text-xs text-zinc-500">{idx + 1}</span>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-zinc-100">
                          {pt.track.title}
                        </div>
                        <div className="truncate text-xs text-zinc-400">
                          {pt.track.artist} •{' '}
                          {pt.track.durationMs ? formatTimestamp(pt.track.durationMs) : '--:--'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setEditingClipPt({ playlistId: selectedPlaylist.id, pt })
                        }
                        className={`inline-flex items-center gap-1 rounded border px-2 py-1 font-mono text-xs ${
                          pt.startMs !== null || pt.endMs !== null
                            ? 'border-blue-800 bg-blue-950/40 text-blue-300'
                            : 'border-zinc-700 bg-[#0c0d10] text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <Scissors className="h-3 w-3" />
                        {pt.startMs !== null || pt.endMs !== null
                          ? `${formatTimestamp(pt.startMs ?? 0, true)} → ${
                              pt.endMs !== null ? formatTimestamp(pt.endMs, true) : 'fim'
                            }`
                          : 'Trecho'}
                      </button>

                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => movePlaylistTrack(selectedPlaylist, idx, -1)}
                        className="rounded border border-zinc-800 p-1.5 text-zinc-400 hover:bg-zinc-800 disabled:opacity-30"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === selectedPlaylist.tracks.length - 1}
                        onClick={() => movePlaylistTrack(selectedPlaylist, idx, 1)}
                        className="rounded border border-zinc-800 p-1.5 text-zinc-400 hover:bg-zinc-800 disabled:opacity-30"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await api.removePlaylistTrack(
                            guildId,
                            selectedPlaylist.id,
                            pt.id
                          );
                          setPlaylists((prev) =>
                            prev.map((p) => (p.id === selectedPlaylist.id ? res.playlist : p))
                          );
                        }}
                        className="rounded border border-zinc-800 p-1.5 text-zinc-400 hover:border-red-900 hover:text-red-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* VIEW C: Histórico Recente */}
        {activeCollection === 'history' && (
          <div className="divide-y divide-zinc-800/80 rounded-lg border border-zinc-800 bg-[#13151a]">
            {history.length === 0 ? (
              <div className="p-8 text-center text-sm text-zinc-500">
                Nenhuma música reproduzida recentemente neste servidor.
              </div>
            ) : (
              history.map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-zinc-900/40"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-zinc-100">
                      {entry.track.title}
                    </div>
                    <div className="truncate text-xs text-zinc-400">
                      {entry.track.artist} • {new Date(entry.playedAt).toLocaleTimeString('pt-BR')}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {(entry.track.startMs !== null || entry.track.endMs !== null) && (
                      <span className="rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 font-mono text-[11px] text-blue-300">
                        {formatTimestamp(entry.track.startMs ?? 0)} →{' '}
                        {entry.track.endMs !== null ? formatTimestamp(entry.track.endMs) : 'fim'}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await api.enqueue(guildId, {
                            trackId: entry.track.trackId,
                            title: entry.track.title,
                            artist: entry.track.artist,
                            coverUrl: entry.track.coverUrl,
                            durationMs: entry.track.durationMs,
                            source: entry.track.source,
                            storageKind: entry.track.storageKind,
                            sourceUrl: entry.track.sourceUrl,
                            storagePath: entry.track.storagePath,
                            startMs: entry.track.startMs,
                            endMs: entry.track.endMs,
                            playNow: true,
                          });
                          onStateChange(res.state);
                          onNotify(`Reproduzindo "${entry.track.title}".`);
                        } catch (err) {
                          onNotify(err instanceof Error ? err.message : 'Erro ao tocar.', true);
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500"
                    >
                      <Play className="h-3 w-3 fill-current" />
                      Tocar agora
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Modals */}
      {editingClipTrack && (
        <ClipRangeModal
          title={editingClipTrack.title}
          durationMs={editingClipTrack.durationMs}
          initialStartMs={editingClipTrack.defaultStartMs}
          initialEndMs={editingClipTrack.defaultEndMs}
          onClose={() => setEditingClipTrack(null)}
          onSave={async (startMs, endMs) => {
            await api.updateLibraryTrack(guildId, editingClipTrack.id, {
              defaultStartMs: startMs,
              defaultEndMs: endMs,
            });
            onNotify('Trecho salvo na música.');
            void loadData();
          }}
        />
      )}

      {editingClipPt && (
        <ClipRangeModal
          title={`${editingClipPt.pt.track.title} (nesta playlist)`}
          durationMs={editingClipPt.pt.track.durationMs}
          initialStartMs={editingClipPt.pt.startMs}
          initialEndMs={editingClipPt.pt.endMs}
          onClose={() => setEditingClipPt(null)}
          onSave={async (startMs, endMs) => {
            const res = await api.updatePlaylistTrackClip(
              guildId,
              editingClipPt.playlistId,
              editingClipPt.pt.id,
              startMs,
              endMs
            );
            setPlaylists((prev) =>
              prev.map((p) => (p.id === editingClipPt.playlistId ? res.playlist : p))
            );
            onNotify('Trecho da faixa na playlist atualizado.');
          }}
        />
      )}

      {editingMeta && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await api.updateLibraryTrack(guildId, editingMeta.id, {
                  title: metaTitle,
                  artist: metaArtist,
                });
                onNotify('Faixa atualizada.');
                setEditingMeta(null);
                void loadData();
              } catch (err) {
                onNotify(err instanceof Error ? err.message : 'Erro ao salvar.', true);
              }
            }}
            className="w-full max-w-md rounded-lg border border-zinc-800 bg-[#13151a] p-5 space-y-4"
          >
            <h3 className="text-sm font-semibold text-zinc-100">Editar Faixa</h3>
            <div>
              <label className="block text-xs text-zinc-400">Título</label>
              <input
                type="text"
                value={metaTitle}
                onChange={(e) => setMetaTitle(e.target.value)}
                className="mt-1 w-full rounded border border-zinc-700 bg-[#0c0d10] px-3 py-2 text-sm text-zinc-100"
                required
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400">Artista</label>
              <input
                type="text"
                value={metaArtist}
                onChange={(e) => setMetaArtist(e.target.value)}
                className="mt-1 w-full rounded border border-zinc-700 bg-[#0c0d10] px-3 py-2 text-sm text-zinc-100"
                required
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingMeta(null)}
                className="rounded border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white"
              >
                Salvar
              </button>
            </div>
          </form>
        </div>
      )}

      {playlistTargetTrack && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-sm rounded-lg border border-zinc-800 bg-[#13151a] p-5 space-y-4">
            <h3 className="text-sm font-semibold text-zinc-100">
              Adicionar "{playlistTargetTrack.title}" à Playlist
            </h3>
            {playlists.length === 0 ? (
              <p className="text-xs text-zinc-400">
                Nenhuma playlist criada ainda. Clique em "+ Nova Playlist" na barra da Biblioteca.
              </p>
            ) : (
              <select
                value={selectedPlaylistModalId}
                onChange={(e) => setSelectedPlaylistModalId(e.target.value)}
                className="w-full rounded border border-zinc-700 bg-[#0c0d10] px-3 py-2 text-sm text-zinc-100"
              >
                {playlists.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPlaylistTargetTrack(null)}
                className="rounded border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300"
              >
                Fechar
              </button>
              {playlists.length > 0 && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await api.addPlaylistTrack(guildId, selectedPlaylistModalId, {
                        trackId: playlistTargetTrack.id,
                      });
                      onNotify('Faixa adicionada à playlist.');
                      setPlaylistTargetTrack(null);
                      void loadData();
                    } catch (err) {
                      onNotify(err instanceof Error ? err.message : 'Erro ao adicionar.', true);
                    }
                  }}
                  className="rounded bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white"
                >
                  Adicionar
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
