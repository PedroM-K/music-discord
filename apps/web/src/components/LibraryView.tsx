import { useCallback, useEffect, useState } from 'react';
import {
  Disc3,
  Edit3,
  HardDrive,
  Heart,
  Link2,
  ListPlus,
  Play,
  Plus,
  Scissors,
  Search,
  Trash2,
} from 'lucide-react';
import {
  formatTimestamp,
  type GuildRuntimeState,
  type LibraryTrack,
  type Playlist,
} from '@music-discord/shared';
import { api } from '../lib/api';
import { ClipRangeModal } from './ClipRangeModal';

interface LibraryViewProps {
  guildId: string;
  onStateChange: (state: GuildRuntimeState) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function LibraryView({ guildId, onStateChange, onNotify }: LibraryViewProps) {
  const [tracks, setTracks] = useState<LibraryTrack[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [kindFilter, setKindFilter] = useState<'all' | 'stored_file' | 'external_reference'>('all');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [loading, setLoading] = useState(true);

  const [editingClip, setEditingClip] = useState<LibraryTrack | null>(null);
  const [editingMeta, setEditingMeta] = useState<LibraryTrack | null>(null);
  const [metaTitle, setMetaTitle] = useState('');
  const [metaArtist, setMetaArtist] = useState('');
  const [playlistTargetTrack, setPlaylistTargetTrack] = useState<LibraryTrack | null>(null);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [libRes, plRes] = await Promise.all([
        api.getLibrary(guildId, search || undefined, sourceFilter),
        api.getPlaylists(guildId),
      ]);
      setTracks(libRes.tracks);
      setPlaylists(plRes.playlists);
      if (plRes.playlists[0] && !selectedPlaylistId) {
        setSelectedPlaylistId(plRes.playlists[0].id);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao carregar biblioteca.', true);
    } finally {
      setLoading(false);
    }
  }, [guildId, search, sourceFilter, onNotify, selectedPlaylistId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filtered = tracks.filter((t) => {
    if (kindFilter !== 'all' && t.storageKind !== kindFilter) return false;
    if (onlyFavorites && !t.isFavorite) return false;
    return true;
  });

  const playlistNameMap = new Map(playlists.map((p) => [p.id, p.name]));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-zinc-100">Biblioteca Musical</h2>
          <p className="text-xs text-zinc-400">
            Distingue arquivos de áudio armazenados no sistema de referências e metadados externos.
          </p>
        </div>

        <button
          type="button"
          onClick={async () => {
            try {
              const res = await api.playFavorites(guildId);
              onStateChange(res.state);
              onNotify(`Tocando ${res.enqueuedCount} faixa(s) favorita(s).`);
            } catch (err) {
              onNotify(err instanceof Error ? err.message : 'Sem favoritas reproduzíveis.', true);
            }
          }}
          className="inline-flex items-center gap-1.5 rounded bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-100 hover:bg-zinc-700"
        >
          <Play className="h-3.5 w-3.5 fill-current text-rose-400" />
          Tocar Favoritas
        </button>
      </div>

      {/* Filters */}
      <div className="grid gap-3 rounded-lg border border-zinc-800 bg-[#13151a] p-4 md:grid-cols-[1fr_170px_190px_auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrar por nome ou artista..."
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
          <option value="audius">Audius</option>
          <option value="direct_url">URL Direta</option>
          <option value="soundcloud">SoundCloud</option>
          <option value="youtube">YouTube</option>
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

        <button
          type="button"
          onClick={() => setOnlyFavorites((v) => !v)}
          className={`inline-flex items-center justify-center gap-1.5 rounded border px-3 py-1.5 text-xs font-medium transition-colors ${
            onlyFavorites
              ? 'border-rose-700 bg-rose-950/50 text-rose-300'
              : 'border-zinc-700 bg-[#0c0d10] text-zinc-300 hover:bg-zinc-800'
          }`}
        >
          <Heart className={`h-3.5 w-3.5 ${onlyFavorites ? 'fill-current' : ''}`} />
          Favoritas
        </button>
      </div>

      {loading ? (
        <div className="rounded-lg border border-zinc-800 bg-[#13151a] p-8 text-center text-sm text-zinc-500">
          Carregando biblioteca...
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-lg border border-zinc-800 bg-[#13151a] p-10 text-center text-sm text-zinc-500">
          Nenhuma faixa encontrada nesta biblioteca.
        </div>
      ) : (
        <div className="divide-y divide-zinc-800/80 rounded-lg border border-zinc-800 bg-[#13151a]">
          {filtered.map((track) => (
            <div
              key={track.id}
              className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between hover:bg-zinc-900/40"
            >
              <div className="flex min-w-0 items-center gap-3.5">
                {track.coverUrl ? (
                  <img
                    src={track.coverUrl}
                    alt={track.title}
                    className="h-12 w-12 shrink-0 rounded object-cover border border-zinc-800"
                  />
                ) : (
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded border border-zinc-800 bg-[#0c0d10] text-zinc-500">
                    <Disc3 className="h-5 w-5" />
                  </div>
                )}

                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-sm font-medium text-zinc-100">
                      {track.title}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                        track.storageKind === 'stored_file'
                          ? 'border border-emerald-900/70 bg-emerald-950/40 text-emerald-300'
                          : 'border border-zinc-700 bg-zinc-800/70 text-zinc-300'
                      }`}
                    >
                      {track.storageKind === 'stored_file' ? (
                        <>
                          <HardDrive className="h-2.5 w-2.5" /> Arquivo armazenado
                        </>
                      ) : (
                        <>
                          <Link2 className="h-2.5 w-2.5" /> Referência ({track.source})
                        </>
                      )}
                    </span>
                  </div>

                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                    <span>{track.artist}</span>
                    <span>•</span>
                    <span className="font-mono">
                      {track.durationMs ? formatTimestamp(track.durationMs) : '--:--'}
                    </span>
                    <span>•</span>
                    <span>{new Date(track.createdAt).toLocaleDateString('pt-BR')}</span>
                    {track.playlistIds && track.playlistIds.length > 0 && (
                      <>
                        <span>•</span>
                        <span className="text-zinc-300">
                          Playlists:{' '}
                          {track.playlistIds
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
                      await api.updateLibraryTrack(guildId, track.id, {
                        isFavorite: !track.isFavorite,
                      });
                      void loadData();
                    } catch (err) {
                      onNotify(err instanceof Error ? err.message : 'Erro ao favoritar.', true);
                    }
                  }}
                  className={`rounded border p-1.5 transition-colors ${
                    track.isFavorite
                      ? 'border-rose-800 bg-rose-950/40 text-rose-400'
                      : 'border-zinc-800 bg-[#0c0d10] text-zinc-500 hover:text-rose-300'
                  }`}
                  title={track.isFavorite ? 'Remover dos favoritos' : 'Favoritar'}
                >
                  <Heart className={`h-3.5 w-3.5 ${track.isFavorite ? 'fill-current' : ''}`} />
                </button>

                <button
                  type="button"
                  onClick={() => setEditingClip(track)}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-1 font-mono text-xs ${
                    track.defaultStartMs !== null || track.defaultEndMs !== null
                      ? 'border-blue-800 bg-blue-950/40 text-blue-300'
                      : 'border-zinc-700 bg-[#0c0d10] text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Scissors className="h-3 w-3" />
                  {track.defaultStartMs !== null || track.defaultEndMs !== null
                    ? `${formatTimestamp(track.defaultStartMs ?? 0, true)} → ${
                        track.defaultEndMs !== null
                          ? formatTimestamp(track.defaultEndMs, true)
                          : 'fim'
                      }`
                    : 'Trecho'}
                </button>

                {(track.playable ||
                  track.source === 'youtube' ||
                  track.source === 'youtube_music' ||
                  track.source === 'soundcloud') && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const res = await api.enqueueLibraryTrack(guildId, track.id);
                        onStateChange(res.state);
                        onNotify(`"${track.title}" adicionada à fila.`);
                      } catch (err) {
                        onNotify(err instanceof Error ? err.message : 'Erro ao enfileirar.', true);
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-500"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Fila
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setPlaylistTargetTrack(track)}
                  className="rounded border border-zinc-700 bg-[#0c0d10] p-1.5 text-zinc-300 hover:bg-zinc-800"
                  title="Adicionar à playlist"
                >
                  <ListPlus className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setEditingMeta(track);
                    setMetaTitle(track.title);
                    setMetaArtist(track.artist);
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
                      await api.deleteLibraryTrack(guildId, track.id);
                      onNotify(`"${track.title}" removida da biblioteca.`);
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
          ))}
        </div>
      )}

      {editingClip && (
        <ClipRangeModal
          title={editingClip.title}
          durationMs={editingClip.durationMs}
          initialStartMs={editingClip.defaultStartMs}
          initialEndMs={editingClip.defaultEndMs}
          onClose={() => setEditingClip(null)}
          onSave={async (startMs, endMs) => {
            await api.updateLibraryTrack(guildId, editingClip.id, {
              defaultStartMs: startMs,
              defaultEndMs: endMs,
            });
            onNotify('Trecho padrão atualizado.');
            void loadData();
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
                Nenhuma playlist criada ainda. Crie uma na aba Playlists.
              </p>
            ) : (
              <select
                value={selectedPlaylistId}
                onChange={(e) => setSelectedPlaylistId(e.target.value)}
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
                      await api.addPlaylistTrack(guildId, selectedPlaylistId, {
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
