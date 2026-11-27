import { useState } from 'react';
import {
  Disc3,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Scissors,
  Shuffle,
  SkipBack,
  SkipForward,
  Square,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  formatTimestamp,
  type GuildRuntimeState,
  type RepeatMode,
} from '@music-discord/shared';
import { api } from '../lib/api';

interface PlayerOverviewProps {
  guildId: string;
  state: GuildRuntimeState;
  displayPositionMs: number;
  onStateChange: (state: GuildRuntimeState) => void;
  onNotify: (msg: string, isError?: boolean) => void;
  onNavigateQueue: () => void;
}

export function formatUptime(ms: number): string {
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

export function PlayerOverview({
  guildId,
  state,
  displayPositionMs,
  onStateChange,
  onNotify,
  onNavigateQueue,
}: PlayerOverviewProps) {
  const [busy, setBusy] = useState(false);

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

  return (
    <div className="space-y-6">
      {/* Status Strip */}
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
          <div className="mt-1 truncate text-sm font-medium text-zinc-100">
            {state.guildName}
          </div>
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
            Fila
          </div>
          <div className="mt-1 font-mono text-sm font-medium tabular-nums text-zinc-100">
            {state.queue.length} {state.queue.length === 1 ? 'faixa' : 'faixas'}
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

      {/* Main Player Console */}
      <div className="rounded-lg border border-zinc-800 bg-[#13151a] p-5 sm:p-6">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center">
          {/* Artwork */}
          <div className="h-32 w-32 shrink-0 overflow-hidden rounded-md border border-zinc-800 bg-[#0c0d10] flex items-center justify-center">
            {track?.coverUrl ? (
              <img
                src={track.coverUrl}
                alt={track.title}
                className="h-full w-full object-cover"
              />
            ) : (
              <Disc3
                className={`h-12 w-12 text-zinc-600 ${
                  state.status === 'playing' ? 'animate-spin' : ''
                }`}
                style={{ animationDuration: '6s' }}
              />
            )}
          </div>

          {/* Track Metadata & Progress */}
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
                  {track ? track.title : 'Nenhuma música selecionada'}
                </h2>
                <p className="truncate text-sm text-zinc-400">
                  {track ? track.artist : 'Adicione músicas ou inicie uma playlist'}
                </p>
              </div>

              {track && (track.startMs !== null || track.endMs !== null) && (
                <div className="flex items-center gap-1.5 rounded border border-blue-900/60 bg-blue-950/30 px-2.5 py-1 font-mono text-xs text-blue-300">
                  <Scissors className="h-3.5 w-3.5" />
                  <span>
                    Trecho: {formatTimestamp(track.startMs ?? 0, true)} →{' '}
                    {track.endMs !== null ? formatTimestamp(track.endMs, true) : 'fim'}
                  </span>
                </div>
              )}
            </div>

            {/* Progress Bar */}
            <div className="space-y-1.5">
              <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full bg-blue-500 transition-[width] duration-200"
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

            {/* Transport & Volume */}
            <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
              <div className="flex items-center gap-2">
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
                    disabled={busy || state.queue.length === 0}
                    onClick={() =>
                      runAction(() =>
                        state.status === 'paused' ? api.resume(guildId) : api.play(guildId)
                      )
                    }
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
                  title="Parar e limpar fila"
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
                  title={`Repetição: ${state.repeatMode}`}
                  className={`flex items-center gap-1 rounded-md border px-2.5 py-2 text-xs font-medium transition-colors ${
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
                  <span className="hidden sm:inline">
                    {state.repeatMode === 'off'
                      ? 'Sem repetição'
                      : state.repeatMode === 'track'
                        ? 'Repetir faixa'
                        : 'Repetir fila'}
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
                  onChange={(e) => {
                    const nextVol = Number(e.target.value);
                    onStateChange({ ...state, volume: nextVol });
                  }}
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

        {state.lastError && (
          <div className="mt-4 rounded border border-amber-900/70 bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-300">
            {state.lastError}
          </div>
        )}
      </div>

      {/* Upcoming Queue Summary */}
      <div className="rounded-lg border border-zinc-800 bg-[#13151a]">
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3.5">
          <h3 className="text-sm font-semibold text-zinc-100">Próximas na fila</h3>
          <button
            type="button"
            onClick={onNavigateQueue}
            className="text-xs font-medium text-blue-400 hover:text-blue-300"
          >
            Gerenciar fila completa
          </button>
        </div>

        {state.queue.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-zinc-500">
            A fila está vazia no momento.
          </div>
        ) : (
          <div className="divide-y divide-zinc-800/70">
            {state.queue.slice(0, 5).map((item, idx) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-4 px-5 py-3 hover:bg-zinc-900/40"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="w-5 font-mono text-xs text-zinc-500">
                    {idx === 0 ? '▶' : idx + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-zinc-100">{item.title}</div>
                    <div className="truncate text-xs text-zinc-400">{item.artist}</div>
                  </div>
                </div>
                <div className="flex items-center gap-3 font-mono text-xs text-zinc-400">
                  {(item.startMs !== null || item.endMs !== null) && (
                    <span className="rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[11px] text-blue-300">
                      {formatTimestamp(item.startMs ?? 0)} →{' '}
                      {item.endMs !== null ? formatTimestamp(item.endMs) : 'fim'}
                    </span>
                  )}
                  <span>{item.durationMs ? formatTimestamp(item.durationMs) : '--:--'}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
