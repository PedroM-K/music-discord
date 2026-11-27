import { useCallback, useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Edit3,
  ListMusic,
  Play,
  Plus,
  Repeat,
  Scissors,
  Shuffle,
  Trash2,
} from 'lucide-react';
import {
  formatTimestamp,
  type GuildRuntimeState,
  type LibraryTrack,
  type Playlist,
  type PlaylistTrack,
  type RepeatMode,
} from '@music-discord/shared';
import { api } from '../lib/api';
import { ClipRangeModal } from './ClipRangeModal';

interface PlaylistsViewProps {
  guildId: string;
  onStateChange: (state: GuildRuntimeState) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function PlaylistsView({ guildId, onStateChange, onNotify }: PlaylistsViewProps) {
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [library, setLibrary] = useState<LibraryTrack[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [renameText, setRenameText] = useState('');
  const [addTrackId, setAddTrackId] = useState('');
  const [editingClip, setEditingClip] = useState<PlaylistTrack | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [plRes, libRes] = await Promise.all([
        api.getPlaylists(guildId),
        api.getLibrary(guildId),
      ]);
      setPlaylists(plRes.playlists);
      setLibrary(libRes.tracks);
      if (libRes.tracks[0] && !addTrackId) {
        setAddTrackId(libRes.tracks[0].id);
      }
      setSelectedId((prev) =>
        prev && plRes.playlists.some((p) => p.id === prev)
          ? prev
          : (plRes.playlists[0]?.id ?? null)
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao carregar playlists.', true);
    }
  }, [guildId, onNotify, addTrackId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const active = playlists.find((p) => p.id === selectedId) ?? null;

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    try {
      const res = await api.createPlaylist(guildId, { name: newName.trim() });
      setNewName('');
      setSelectedId(res.playlist.id);
      onNotify(`Playlist "${res.playlist.name}" criada.`);
      void loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao criar playlist.', true);
    }
  }

  async function moveTrack(index: number, delta: -1 | 1) {
    if (!active) return;
    const target = index + delta;
    if (target < 0 || target >= active.tracks.length) return;
    const ids = active.tracks.map((t) => t.id);
    [ids[index], ids[target]] = [ids[target], ids[index]];
    try {
      const res = await api.reorderPlaylistTracks(guildId, active.id, ids);
      setPlaylists((prev) => prev.map((p) => (p.id === active.id ? res.playlist : p)));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao reordenar.', true);
    }
  }

  function nextRepeat(mode: RepeatMode): RepeatMode {
    if (mode === 'off') return 'queue';
    if (mode === 'queue') return 'track';
    return 'off';
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
      {/* Sidebar list of playlists */}
      <div className="space-y-4">
        <form onSubmit={handleCreate} className="flex gap-2">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Nova playlist..."
            className="min-w-0 flex-1 rounded border border-zinc-700 bg-[#0c0d10] px-3 py-1.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!newName.trim()}
            className="rounded bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-40"
          >
            Criar
          </button>
        </form>

        <div className="divide-y divide-zinc-800/70 rounded-lg border border-zinc-800 bg-[#13151a]">
          {playlists.length === 0 ? (
            <div className="p-6 text-center text-xs text-zinc-500">Nenhuma playlist salva.</div>
          ) : (
            playlists.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setSelectedId(p.id);
                  setRenaming(false);
                }}
                className={`flex w-full items-center justify-between px-4 py-3 text-left transition-colors ${
                  p.id === selectedId
                    ? 'bg-zinc-800/80 text-zinc-50'
                    : 'text-zinc-300 hover:bg-zinc-900/50'
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{p.name}</div>
                  <div className="text-xs text-zinc-500">
                    {p.tracks.length} {p.tracks.length === 1 ? 'faixa' : 'faixas'}
                  </div>
                </div>
                <ListMusic className="h-4 w-4 shrink-0 text-zinc-500" />
              </button>
            ))
          )}
        </div>
      </div>

      {/* Active Playlist Detail */}
      <div>
        {!active ? (
          <div className="rounded-lg border border-zinc-800 bg-[#13151a] p-12 text-center text-sm text-zinc-500">
            Selecione ou crie uma playlist para gerenciar suas faixas e intervalos.
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-lg border border-zinc-800 bg-[#13151a] p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  {renaming ? (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!renameText.trim()) return;
                        const res = await api.updatePlaylist(guildId, active.id, {
                          name: renameText.trim(),
                        });
                        setPlaylists((prev) =>
                          prev.map((p) => (p.id === active.id ? res.playlist : p))
                        );
                        setRenaming(false);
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
                      <h3 className="text-lg font-semibold text-zinc-100">{active.name}</h3>
                      <button
                        type="button"
                        onClick={() => {
                          setRenameText(active.name);
                          setRenaming(true);
                        }}
                        className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                        title="Renomear playlist"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                  <p className="mt-0.5 text-xs text-zinc-400">
                    {active.tracks.length} faixa(s) configurada(s)
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const res = await api.playPlaylist(guildId, active.id, {
                          shuffle: false,
                          replaceQueue: true,
                        });
                        onStateChange(res.state);
                        onNotify(`Reproduzindo "${active.name}" (${res.enqueuedCount} faixas).`);
                      } catch (err) {
                        onNotify(err instanceof Error ? err.message : 'Erro ao reproduzir.', true);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    Reproduzir inteira
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const res = await api.playPlaylist(guildId, active.id, {
                          shuffle: true,
                          replaceQueue: true,
                        });
                        onStateChange(res.state);
                        onNotify(`Reproduzindo "${active.name}" no modo aleatório.`);
                      } catch (err) {
                        onNotify(err instanceof Error ? err.message : 'Erro ao reproduzir.', true);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded border border-zinc-700 bg-[#0c0d10] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                    Aleatório
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      const next = nextRepeat(active.repeatMode);
                      const res = await api.updatePlaylist(guildId, active.id, { repeatMode: next });
                      setPlaylists((prev) =>
                        prev.map((p) => (p.id === active.id ? res.playlist : p))
                      );
                    }}
                    className={`inline-flex items-center gap-1.5 rounded border px-3 py-1.5 text-xs font-medium ${
                      active.repeatMode !== 'off'
                        ? 'border-blue-600 bg-blue-600/20 text-blue-300'
                        : 'border-zinc-700 bg-[#0c0d10] text-zinc-300'
                    }`}
                  >
                    <Repeat className="h-3.5 w-3.5" />
                    {active.repeatMode === 'off'
                      ? 'Repetição: Off'
                      : active.repeatMode === 'queue'
                        ? 'Repetir Playlist'
                        : 'Repetir Faixa'}
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      await api.deletePlaylist(guildId, active.id);
                      onNotify(`Playlist "${active.name}" excluída.`);
                      void loadAll();
                    }}
                    className="rounded border border-red-900/60 bg-red-950/30 p-1.5 text-red-300 hover:bg-red-950/60"
                    title="Excluir playlist"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Add track from library */}
              <div className="flex flex-wrap items-center gap-2 border-t border-zinc-800 pt-4">
                <select
                  value={addTrackId}
                  onChange={(e) => setAddTrackId(e.target.value)}
                  className="min-w-[220px] flex-1 rounded border border-zinc-700 bg-[#0c0d10] px-3 py-1.5 text-xs text-zinc-200"
                >
                  {library.length === 0 ? (
                    <option value="">Biblioteca vazia — adicione faixas primeiro</option>
                  ) : (
                    library.map((t) => (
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
                      const res = await api.addPlaylistTrack(guildId, active.id, {
                        trackId: addTrackId,
                      });
                      setPlaylists((prev) =>
                        prev.map((p) => (p.id === active.id ? res.playlist : p))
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

            {/* Playlist tracks */}
            <div className="divide-y divide-zinc-800/80 rounded-lg border border-zinc-800 bg-[#13151a]">
              {active.tracks.length === 0 ? (
                <div className="p-8 text-center text-xs text-zinc-500">
                  Esta playlist ainda não possui faixas.
                </div>
              ) : (
                active.tracks.map((pt, idx) => (
                  <div
                    key={pt.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-zinc-900/40"
                  >
                    <div className="flex min-w-0 items-center gap-3">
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
                        onClick={() => setEditingClip(pt)}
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
                        onClick={() => moveTrack(idx, -1)}
                        className="rounded border border-zinc-800 p-1.5 text-zinc-400 hover:bg-zinc-800 disabled:opacity-30"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === active.tracks.length - 1}
                        onClick={() => moveTrack(idx, 1)}
                        className="rounded border border-zinc-800 p-1.5 text-zinc-400 hover:bg-zinc-800 disabled:opacity-30"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await api.removePlaylistTrack(guildId, active.id, pt.id);
                          setPlaylists((prev) =>
                            prev.map((p) => (p.id === active.id ? res.playlist : p))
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
      </div>

      {editingClip && active && (
        <ClipRangeModal
          title={`${editingClip.track.title} (nesta playlist)`}
          durationMs={editingClip.track.durationMs}
          initialStartMs={editingClip.startMs}
          initialEndMs={editingClip.endMs}
          onClose={() => setEditingClip(null)}
          onSave={async (startMs, endMs) => {
            const res = await api.updatePlaylistTrackClip(
              guildId,
              active.id,
              editingClip.id,
              startMs,
              endMs
            );
            setPlaylists((prev) => prev.map((p) => (p.id === active.id ? res.playlist : p)));
            onNotify('Intervalo da faixa na playlist atualizado.');
          }}
        />
      )}
    </div>
  );
}
