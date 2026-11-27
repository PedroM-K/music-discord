import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  Link2,
  ListPlus,
  Play,
  Plus,
  Search,
  Upload,
} from 'lucide-react';
import {
  formatTimestamp,
  parseTimestamp,
  validateClipRange,
  type GuildRuntimeState,
  type MusicSource,
  type Playlist,
  type ProviderResolveResult,
  type ProviderSearchResult,
} from '@music-discord/shared';
import { api } from '../lib/api';

interface AddMusicViewProps {
  guildId: string;
  onStateChange: (state: GuildRuntimeState) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function AddMusicView({ guildId, onStateChange, onNotify }: AddMusicViewProps) {
  const [mode, setMode] = useState<'link_search' | 'upload'>('link_search');
  const [queryOrUrl, setQueryOrUrl] = useState('');
  const [sourceFilter, setSourceFilter] = useState<MusicSource | 'all'>('all');
  const [searching, setSearching] = useState(false);

  const [resolvedUrlResult, setResolvedUrlResult] = useState<ProviderResolveResult | null>(null);
  const [searchResults, setSearchResults] = useState<ProviderSearchResult[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);

  // Optional clip range
  const [startText, setStartText] = useState('');
  const [endText, setEndText] = useState('');

  // Playlists for "Adicionar direto à playlist"
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState('');

  // Upload state
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadArtist, setUploadArtist] = useState('');
  const [uploadStart, setUploadStart] = useState('');
  const [uploadEnd, setUploadEnd] = useState('');
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    api
      .getPlaylists(guildId)
      .then((res) => {
        setPlaylists(res.playlists);
        if (res.playlists[0]) setSelectedPlaylistId(res.playlists[0].id);
      })
      .catch(() => {});
  }, [guildId]);

  function getClipRange(durationMs: number | null) {
    const startMs = parseTimestamp(startText);
    const endMs = parseTimestamp(endText);
    const check = validateClipRange(startMs, endMs, durationMs);
    if (!check.valid) throw new Error(check.error);
    return { startMs: check.startMs, endMs: check.endMs };
  }

  async function handleLookup(e: React.FormEvent) {
    e.preventDefault();
    const input = queryOrUrl.trim();
    if (!input) return;

    setSearching(true);
    setResolvedUrlResult(null);
    setSearchResults([]);
    setWarnings([]);

    try {
      if (/^https?:\/\//i.test(input)) {
        const res = await api.resolveUrl(input);
        setResolvedUrlResult(res.result);
      } else {
        const res = await api.searchMusic(input, sourceFilter);
        setSearchResults(res.results);
        setWarnings(res.warnings);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao buscar música.', true);
    } finally {
      setSearching(false);
    }
  }

  async function handleAddToQueue(
    item: {
      title: string;
      artist: string;
      coverUrl: string | null;
      durationMs: number | null;
      source: MusicSource;
      storageKind: 'stored_file' | 'external_reference';
      sourceUrl: string | null;
      playable: boolean;
    },
    playNow = false
  ) {
    if (!item.playable) {
      onNotify(
        'Esta fonte não permite reprodução direta por restrição de DRM/licença. Salve como referência ou envie seu próprio arquivo de áudio.',
        true
      );
      return;
    }

    try {
      const clip = getClipRange(item.durationMs);
      const res = await api.enqueue(guildId, {
        title: item.title,
        artist: item.artist,
        coverUrl: item.coverUrl,
        durationMs: item.durationMs,
        source: item.source,
        storageKind: item.storageKind,
        sourceUrl: item.sourceUrl,
        startMs: clip.startMs,
        endMs: clip.endMs,
        playNow,
      });
      onStateChange(res.state);
      onNotify(playNow ? `Reproduzindo "${item.title}".` : `"${item.title}" adicionada à fila.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Não foi possível adicionar à fila.', true);
    }
  }

  async function handleSaveToLibrary(item: {
    title: string;
    artist: string;
    coverUrl: string | null;
    durationMs: number | null;
    source: MusicSource;
    externalUrl: string | null;
    playable: boolean;
    complianceNote: string | null;
  }) {
    try {
      const clip = getClipRange(item.durationMs);
      const res = await api.addLibraryReference(guildId, {
        title: item.title,
        artist: item.artist,
        coverUrl: item.coverUrl,
        durationMs: item.durationMs,
        source: item.source,
        storageKind: 'external_reference',
        externalUrl: item.externalUrl,
        playable: item.playable,
        complianceNote: item.complianceNote,
        defaultStartMs: clip.startMs,
        defaultEndMs: clip.endMs,
      });
      onNotify(`"${res.track.title}" salva na biblioteca.`);
      return res.track;
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao salvar na biblioteca.', true);
      return null;
    }
  }

  async function handleAddToPlaylist(item: {
    title: string;
    artist: string;
    coverUrl: string | null;
    durationMs: number | null;
    source: MusicSource;
    externalUrl: string | null;
    playable: boolean;
    complianceNote: string | null;
  }) {
    if (!selectedPlaylistId) {
      onNotify('Crie uma playlist primeiro na aba Playlists.', true);
      return;
    }
    const track = await handleSaveToLibrary(item);
    if (!track) return;
    try {
      const clip = getClipRange(item.durationMs);
      await api.addPlaylistTrack(guildId, selectedPlaylistId, {
        trackId: track.id,
        startMs: clip.startMs,
        endMs: clip.endMs,
      });
      onNotify(`"${track.title}" adicionada à playlist.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao adicionar à playlist.', true);
    }
  }

  async function handleUpload(e: React.FormEvent, alsoEnqueue = false) {
    e.preventDefault();
    if (!uploadFile) {
      onNotify('Selecione um arquivo de áudio.', true);
      return;
    }

    setUploading(true);
    try {
      const startMs = parseTimestamp(uploadStart);
      const endMs = parseTimestamp(uploadEnd);
      const check = validateClipRange(startMs, endMs);
      if (!check.valid) throw new Error(check.error);

      const form = new FormData();
      form.append('file', uploadFile);
      if (uploadTitle.trim()) form.append('title', uploadTitle.trim());
      if (uploadArtist.trim()) form.append('artist', uploadArtist.trim());
      if (check.startMs !== null) form.append('defaultStartMs', String(check.startMs));
      if (check.endMs !== null) form.append('defaultEndMs', String(check.endMs));

      const { track } = await api.uploadAudioFile(guildId, form);
      onNotify(`Arquivo "${track.title}" enviado para a biblioteca.`);

      if (alsoEnqueue) {
        const res = await api.enqueueLibraryTrack(guildId, track.id);
        onStateChange(res.state);
        onNotify(`"${track.title}" enviada e adicionada à fila.`);
      }

      setUploadFile(null);
      setUploadTitle('');
      setUploadArtist('');
      setUploadStart('');
      setUploadEnd('');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Falha no envio do arquivo.', true);
    } finally {
      setUploading(false);
    }
  }

  function renderResultCard(item: {
    key: string;
    title: string;
    artist: string;
    coverUrl: string | null;
    durationMs: number | null;
    source: MusicSource;
    externalUrl: string;
    streamUrl: string | null;
    playable: boolean;
    complianceNote: string | null;
  }) {
    return (
      <div
        key={item.key}
        className="rounded-lg border border-zinc-800 bg-[#13151a] p-4 space-y-3"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3.5">
            {item.coverUrl ? (
              <img
                src={item.coverUrl}
                alt={item.title}
                className="h-14 w-14 shrink-0 rounded object-cover border border-zinc-800"
              />
            ) : (
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded border border-zinc-800 bg-[#0c0d10] text-zinc-600">
                <Link2 className="h-5 w-5" />
              </div>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded border border-zinc-700 bg-zinc-800/80 px-1.5 py-0.5 text-[10px] font-medium uppercase text-zinc-300">
                  {item.source}
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                    item.playable
                      ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-900/60'
                      : 'bg-amber-950/60 text-amber-300 border border-amber-900/60'
                  }`}
                >
                  {item.playable ? 'Reprodução direta compatível' : 'Somente referência / metadados'}
                </span>
              </div>
              <h4 className="mt-1 truncate text-sm font-semibold text-zinc-100">{item.title}</h4>
              <p className="truncate text-xs text-zinc-400">
                {item.artist} • {item.durationMs ? formatTimestamp(item.durationMs) : 'Duração variável'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {item.playable && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    handleAddToQueue(
                      {
                        title: item.title,
                        artist: item.artist,
                        coverUrl: item.coverUrl,
                        durationMs: item.durationMs,
                        source: item.source,
                        storageKind: 'external_reference',
                        sourceUrl: item.streamUrl ?? item.externalUrl,
                        playable: item.playable,
                      },
                      false
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Adicionar à fila
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleAddToQueue(
                      {
                        title: item.title,
                        artist: item.artist,
                        coverUrl: item.coverUrl,
                        durationMs: item.durationMs,
                        source: item.source,
                        storageKind: 'external_reference',
                        sourceUrl: item.streamUrl ?? item.externalUrl,
                        playable: item.playable,
                      },
                      true
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded border border-zinc-700 bg-[#0c0d10] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
                >
                  <Play className="h-3.5 w-3.5" />
                  Tocar agora
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => handleSaveToLibrary(item)}
              className="inline-flex items-center gap-1.5 rounded border border-zinc-700 bg-[#0c0d10] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
            >
              <BookmarkPlus className="h-3.5 w-3.5" />
              Salvar na biblioteca
            </button>

            {playlists.length > 0 && (
              <button
                type="button"
                onClick={() => handleAddToPlaylist(item)}
                className="inline-flex items-center gap-1.5 rounded border border-zinc-700 bg-[#0c0d10] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
              >
                <ListPlus className="h-3.5 w-3.5" />
                + Playlist
              </button>
            )}
          </div>
        </div>

        {item.complianceNote && (
          <div
            className={`flex items-start gap-2 rounded border px-3 py-2 text-xs ${
              item.playable
                ? 'border-zinc-800 bg-[#0c0d10] text-zinc-400'
                : 'border-amber-900/60 bg-amber-950/20 text-amber-200'
            }`}
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <div className="space-y-1">
              <p>{item.complianceNote}</p>
              {!item.playable && (
                <div className="flex flex-wrap items-center gap-3 pt-0.5">
                  <button
                    type="button"
                    onClick={async () => {
                      const q =
                        item.artist && !item.artist.includes('Referência')
                          ? `${item.title} ${item.artist}`
                          : item.title;
                      setQueryOrUrl(q);
                      setSearching(true);
                      setResolvedUrlResult(null);
                      setSearchResults([]);
                      setWarnings([]);
                      try {
                        const res = await api.searchMusic(q, 'all');
                        setSearchResults(res.results.filter((r) => r.playable));
                        setWarnings(res.warnings);
                      } catch (err) {
                        onNotify(err instanceof Error ? err.message : 'Erro ao buscar alternativa.', true);
                      } finally {
                        setSearching(false);
                      }
                    }}
                    className="font-medium text-emerald-400 underline hover:text-emerald-300"
                  >
                    Buscar versão reproduzível agora
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('upload')}
                    className="font-medium text-blue-400 underline hover:text-blue-300"
                  >
                    Enviar arquivo de áudio compatível
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-zinc-100">Adicionar Músicas</h2>
          <p className="text-xs text-zinc-400">
            Pesquise em fontes compatíveis, cole um link ou envie arquivos de áudio próprios.
          </p>
        </div>

        <div className="inline-flex rounded-md border border-zinc-800 bg-[#13151a] p-1">
          <button
            type="button"
            onClick={() => setMode('link_search')}
            className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
              mode === 'link_search'
                ? 'bg-zinc-800 text-zinc-100'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Links & Pesquisa
          </button>
          <button
            type="button"
            onClick={() => setMode('upload')}
            className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
              mode === 'upload'
                ? 'bg-zinc-800 text-zinc-100'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Enviar Arquivo Próprio
          </button>
        </div>
      </div>

      {mode === 'link_search' ? (
        <>
          <form
            onSubmit={handleLookup}
            className="rounded-lg border border-zinc-800 bg-[#13151a] p-5 space-y-4"
          >
            <div className="grid gap-3 md:grid-cols-[1fr_180px_auto]">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
                <input
                  type="text"
                  value={queryOrUrl}
                  onChange={(e) => setQueryOrUrl(e.target.value)}
                  placeholder="Cole um link (Audius, URL .mp3/.ogg, SoundCloud, Spotify, YouTube) ou pesquise..."
                  className="w-full rounded-md border border-zinc-700 bg-[#0c0d10] py-2 pl-9 pr-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <select
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value as MusicSource | 'all')}
                className="rounded-md border border-zinc-700 bg-[#0c0d10] px-3 py-2 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none"
              >
                <option value="all">Todas as fontes</option>
                <option value="audius">Audius (Aberto)</option>
                <option value="soundcloud">SoundCloud</option>
                <option value="youtube">YouTube</option>
                <option value="spotify">Spotify (Metadados)</option>
              </select>

              <button
                type="submit"
                disabled={searching || !queryOrUrl.trim()}
                className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50"
              >
                {searching ? 'Buscando...' : 'Buscar / Resolver'}
              </button>
            </div>

            {/* Segment configuration for additions */}
            <div className="grid gap-3 border-t border-zinc-800/80 pt-4 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-zinc-400">
                  Início do trecho (opcional)
                </label>
                <input
                  type="text"
                  value={startText}
                  onChange={(e) => setStartText(e.target.value)}
                  placeholder="Ex: 01:00 ou 01:30.500"
                  className="mt-1 w-full rounded border border-zinc-700 bg-[#0c0d10] px-3 py-1.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-400">
                  Término do trecho (opcional)
                </label>
                <input
                  type="text"
                  value={endText}
                  onChange={(e) => setEndText(e.target.value)}
                  placeholder="Ex: 01:13 ou 00:01:30"
                  className="mt-1 w-full rounded border border-zinc-700 bg-[#0c0d10] px-3 py-1.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-400">
                  Playlist destino (para "+ Playlist")
                </label>
                <select
                  value={selectedPlaylistId}
                  onChange={(e) => setSelectedPlaylistId(e.target.value)}
                  className="mt-1 w-full rounded border border-zinc-700 bg-[#0c0d10] px-3 py-1.5 text-xs text-zinc-200 focus:border-blue-500 focus:outline-none"
                >
                  {playlists.length === 0 ? (
                    <option value="">Nenhuma playlist criada</option>
                  ) : (
                    playlists.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>
          </form>

          {warnings.length > 0 && (
            <div className="rounded border border-zinc-800 bg-[#13151a] px-4 py-3 text-xs text-zinc-400 space-y-1">
              {warnings.map((w, i) => (
                <div key={i}>{w}</div>
              ))}
            </div>
          )}

          {resolvedUrlResult &&
            renderResultCard({
              key: 'resolved-url',
              title: resolvedUrlResult.title,
              artist: resolvedUrlResult.artist,
              coverUrl: resolvedUrlResult.coverUrl,
              durationMs: resolvedUrlResult.durationMs,
              source: resolvedUrlResult.source,
              externalUrl: resolvedUrlResult.externalUrl,
              streamUrl: resolvedUrlResult.streamUrl,
              playable: resolvedUrlResult.playable,
              complianceNote: resolvedUrlResult.complianceNote,
            })}

          {searchResults.length > 0 && (
            <div className="space-y-3">
              {searchResults.map((r) =>
                renderResultCard({
                  key: `${r.source}-${r.externalId}`,
                  title: r.title,
                  artist: r.artist,
                  coverUrl: r.coverUrl,
                  durationMs: r.durationMs,
                  source: r.source,
                  externalUrl: r.externalUrl,
                  streamUrl: r.streamUrl ?? null,
                  playable: r.playable,
                  complianceNote: r.complianceNote,
                })
              )}
            </div>
          )}
        </>
      ) : (
        <form
          onSubmit={(e) => handleUpload(e, false)}
          className="rounded-lg border border-zinc-800 bg-[#13151a] p-5 space-y-4"
        >
          <div className="rounded-md border border-dashed border-zinc-700 bg-[#0c0d10] p-6 text-center">
            <Upload className="mx-auto h-7 w-7 text-zinc-500" />
            <p className="mt-2 text-sm font-medium text-zinc-200">
              {uploadFile ? uploadFile.name : 'Selecione um arquivo de áudio próprio'}
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              Formatos aceitos: MP3, WAV, OGG, OPUS, FLAC, M4A, WEBM (armazenamento privado com validação).
            </p>
            <input
              type="file"
              accept=".mp3,.wav,.ogg,.opus,.flac,.m4a,.webm,audio/*"
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                setUploadFile(file);
                if (file && !uploadTitle) {
                  setUploadTitle(file.name.replace(/\.[a-z0-9]+$/i, ''));
                }
              }}
              className="mt-4 text-xs text-zinc-300 file:mr-3 file:rounded file:border-0 file:bg-zinc-800 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-zinc-200 hover:file:bg-zinc-700"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-zinc-300">Nome da música</label>
              <input
                type="text"
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
                placeholder="Ex: Tema Principal"
                className="mt-1 w-full rounded border border-zinc-700 bg-[#0c0d10] px-3 py-2 text-sm text-zinc-100 focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-300">Artista / Origem</label>
              <input
                type="text"
                value={uploadArtist}
                onChange={(e) => setUploadArtist(e.target.value)}
                placeholder="Ex: Arquivo Próprio"
                className="mt-1 w-full rounded border border-zinc-700 bg-[#0c0d10] px-3 py-2 text-sm text-zinc-100 focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-300">
                Início padrão (opcional)
              </label>
              <input
                type="text"
                value={uploadStart}
                onChange={(e) => setUploadStart(e.target.value)}
                placeholder="01:00"
                className="mt-1 w-full rounded border border-zinc-700 bg-[#0c0d10] px-3 py-2 font-mono text-sm text-zinc-100 focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-300">
                Término padrão (opcional)
              </label>
              <input
                type="text"
                value={uploadEnd}
                onChange={(e) => setUploadEnd(e.target.value)}
                placeholder="01:13"
                className="mt-1 w-full rounded border border-zinc-700 bg-[#0c0d10] px-3 py-2 font-mono text-sm text-zinc-100 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2">
            <button
              type="submit"
              disabled={uploading || !uploadFile}
              className="rounded bg-zinc-800 px-4 py-2 text-xs font-medium text-zinc-100 hover:bg-zinc-700 disabled:opacity-50"
            >
              {uploading ? 'Enviando...' : 'Salvar apenas na biblioteca'}
            </button>
            <button
              type="button"
              disabled={uploading || !uploadFile}
              onClick={(e) => handleUpload(e, true)}
              className="rounded bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50"
            >
              {uploading ? 'Enviando...' : 'Enviar e adicionar à fila'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
