import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  GripVertical,
  Play,
  Save,
  Scissors,
  Trash2,
} from 'lucide-react';
import { formatTimestamp, type GuildRuntimeState, type QueueItem } from '@music-discord/shared';
import { api } from '../lib/api';
import { ClipRangeModal } from './ClipRangeModal';

interface QueueViewProps {
  guildId: string;
  state: GuildRuntimeState;
  onStateChange: (state: GuildRuntimeState) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function QueueView({ guildId, state, onStateChange, onNotify }: QueueViewProps) {
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [editingClip, setEditingClip] = useState<QueueItem | null>(null);
  const [savingPlaylist, setSavingPlaylist] = useState(false);
  const [playlistName, setPlaylistName] = useState('');
  const [showSavePrompt, setShowSavePrompt] = useState(false);

  async function commitOrder(orderedIds: string[]) {
    try {
      const res = await api.reorderQueue(guildId, orderedIds, state.revision);
      onStateChange(res.state);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao reordenar fila.', true);
    }
  }

  function handleDrop(targetId: string) {
    if (!draggedId || draggedId === targetId) return;
    const ids = state.queue.map((q) => q.id);
    const fromIdx = ids.indexOf(draggedId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    ids.splice(fromIdx, 1);
    ids.splice(toIdx, 0, draggedId);
    setDraggedId(null);
    void commitOrder(ids);
  }

  function moveStep(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= state.queue.length) return;
    const ids = state.queue.map((q) => q.id);
    [ids[index], ids[target]] = [ids[target], ids[index]];
    void commitOrder(ids);
  }

  async function handleSaveAsPlaylist(e: React.FormEvent) {
    e.preventDefault();
    if (!playlistName.trim()) return;
    setSavingPlaylist(true);
    try {
      const res = await api.saveQueueAsPlaylist(guildId, playlistName.trim());
      onNotify(`Playlist "${res.playlist.name}" salva com ${res.playlist.tracks.length} faixa(s).`);
      setPlaylistName('');
      setShowSavePrompt(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao salvar playlist.', true);
    } finally {
      setSavingPlaylist(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-zinc-100">
            Fila de Reprodução ({state.queue.length})
          </h2>
          <p className="text-xs text-zinc-400">
            Arraste as faixas para reorganizar, edite trechos exatos ou pule diretamente para uma faixa.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={state.queue.length === 0}
            onClick={() => setShowSavePrompt((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded border border-zinc-700 bg-[#13151a] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
          >
            <Save className="h-3.5 w-3.5" />
            Salvar fila como playlist
          </button>

          <button
            type="button"
            disabled={state.queue.length === 0}
            onClick={async () => {
              try {
                const res = await api.clearQueue(guildId);
                onStateChange(res.state);
                onNotify('Fila limpa.');
              } catch (err) {
                onNotify(err instanceof Error ? err.message : 'Erro ao limpar fila.', true);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded border border-red-900/60 bg-red-950/30 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-950/60 disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Limpar fila
          </button>
        </div>
      </div>

      {showSavePrompt && (
        <form
          onSubmit={handleSaveAsPlaylist}
          className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-800 bg-[#13151a] p-4"
        >
          <input
            type="text"
            value={playlistName}
            onChange={(e) => setPlaylistName(e.target.value)}
            placeholder="Nome da nova playlist"
            className="flex-1 min-w-[200px] rounded border border-zinc-700 bg-[#0c0d10] px-3 py-1.5 text-sm text-zinc-100 focus:border-blue-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={savingPlaylist || !playlistName.trim()}
            className="rounded bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50"
          >
            {savingPlaylist ? 'Salvando...' : 'Criar playlist'}
          </button>
        </form>
      )}

      {state.queue.length === 0 ? (
        <div className="rounded-lg border border-zinc-800 bg-[#13151a] px-6 py-12 text-center text-sm text-zinc-500">
          Nenhuma faixa na fila. Adicione músicas na aba "Adicionar Músicas" ou inicie uma playlist.
        </div>
      ) : (
        <div className="divide-y divide-zinc-800/80 rounded-lg border border-zinc-800 bg-[#13151a]">
          {state.queue.map((item, idx) => {
            const isCurrent = state.currentTrack?.id === item.id;
            return (
              <div
                key={item.id}
                draggable
                onDragStart={() => setDraggedId(item.id)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => handleDrop(item.id)}
                className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors ${
                  isCurrent ? 'bg-blue-950/20' : 'hover:bg-zinc-900/40'
                }`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <span
                    className="cursor-grab text-zinc-600 hover:text-zinc-300"
                    title="Arraste para reordenar"
                  >
                    <GripVertical className="h-4 w-4" />
                  </span>
                  <span className="w-6 font-mono text-xs text-zinc-500">
                    {isCurrent ? '▶' : idx + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium text-zinc-100">
                        {item.title}
                      </span>
                      {isCurrent && (
                        <span className="rounded bg-blue-600/20 px-1.5 py-0.5 text-[10px] font-medium text-blue-300">
                          Atual
                        </span>
                      )}
                    </div>
                    <div className="truncate text-xs text-zinc-400">
                      {item.artist} • pedido por {item.requestedByName}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingClip(item)}
                    className={`inline-flex items-center gap-1 rounded border px-2 py-1 font-mono text-xs ${
                      item.startMs !== null || item.endMs !== null
                        ? 'border-blue-800 bg-blue-950/40 text-blue-300'
                        : 'border-zinc-700 bg-[#0c0d10] text-zinc-400 hover:text-zinc-200'
                    }`}
                    title="Editar trecho de reprodução"
                  >
                    <Scissors className="h-3 w-3" />
                    {item.startMs !== null || item.endMs !== null
                      ? `${formatTimestamp(item.startMs ?? 0, true)} → ${
                          item.endMs !== null ? formatTimestamp(item.endMs, true) : 'fim'
                        }`
                      : item.durationMs
                        ? formatTimestamp(item.durationMs)
                        : 'Trecho'}
                  </button>

                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveStep(idx, -1)}
                    className="rounded border border-zinc-800 p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-30"
                    title="Mover para cima"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === state.queue.length - 1}
                    onClick={() => moveStep(idx, 1)}
                    className="rounded border border-zinc-800 p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-30"
                    title="Mover para baixo"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const res = await api.play(guildId, item.id);
                        onStateChange(res.state);
                      } catch (err) {
                        onNotify(err instanceof Error ? err.message : 'Erro ao pular para faixa.', true);
                      }
                    }}
                    className="rounded border border-zinc-700 bg-[#0c0d10] p-1.5 text-zinc-300 hover:bg-zinc-800"
                    title="Pular para esta faixa"
                  >
                    <Play className="h-3.5 w-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const res = await api.removeQueueItem(guildId, item.id);
                        onStateChange(res.state);
                      } catch (err) {
                        onNotify(err instanceof Error ? err.message : 'Erro ao remover faixa.', true);
                      }
                    }}
                    className="rounded border border-zinc-800 p-1.5 text-zinc-400 hover:border-red-900 hover:text-red-300"
                    title="Remover da fila"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {editingClip && (
        <ClipRangeModal
          title={editingClip.title}
          durationMs={editingClip.durationMs}
          initialStartMs={editingClip.startMs}
          initialEndMs={editingClip.endMs}
          onClose={() => setEditingClip(null)}
          onSave={async (startMs, endMs) => {
            const res = await api.updateQueueClip(guildId, editingClip.id, startMs, endMs);
            onStateChange(res.state);
            onNotify('Intervalo da fila atualizado.');
          }}
        />
      )}
    </div>
  );
}
