import { useState } from 'react';
import { X, Scissors } from 'lucide-react';
import { formatTimestamp, parseTimestamp, validateClipRange } from '@music-discord/shared';

interface ClipRangeModalProps {
  title: string;
  durationMs: number | null;
  initialStartMs: number | null;
  initialEndMs: number | null;
  onSave: (startMs: number | null, endMs: number | null) => Promise<void>;
  onClose: () => void;
}

export function ClipRangeModal({
  title,
  durationMs,
  initialStartMs,
  initialEndMs,
  onSave,
  onClose,
}: ClipRangeModalProps) {
  const [startText, setStartText] = useState(
    initialStartMs !== null ? formatTimestamp(initialStartMs, true) : ''
  );
  const [endText, setEndText] = useState(
    initialEndMs !== null ? formatTimestamp(initialEndMs, true) : ''
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const previewValidation = (() => {
    try {
      const s = parseTimestamp(startText);
      const e = parseTimestamp(endText);
      return validateClipRange(s, e, durationMs);
    } catch (err) {
      return {
        valid: false,
        startMs: null,
        endMs: null,
        segmentDurationMs: null,
        error: err instanceof Error ? err.message : 'Formato inválido',
      };
    }
  })();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!previewValidation.valid) {
      setError(previewValidation.error ?? 'Intervalo inválido.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(previewValidation.startMs, previewValidation.endMs);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao salvar intervalo.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-lg border border-zinc-800 bg-[#13151a] p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-zinc-800 pb-3">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-zinc-400">
              <Scissors className="h-3.5 w-3.5 text-blue-400" />
              Trecho de Reprodução
            </div>
            <h3 className="mt-1 text-sm font-semibold text-zinc-100 line-clamp-1">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-300">
                Início (opcional)
              </label>
              <input
                type="text"
                value={startText}
                onChange={(e) => setStartText(e.target.value)}
                placeholder="01:00"
                className="mt-1.5 w-full rounded border border-zinc-700 bg-[#0c0d10] px-3 py-2 font-mono text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-300">
                Término (opcional)
              </label>
              <input
                type="text"
                value={endText}
                onChange={(e) => setEndText(e.target.value)}
                placeholder="01:13"
                className="mt-1.5 w-full rounded border border-zinc-700 bg-[#0c0d10] px-3 py-2 font-mono text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="rounded border border-zinc-800 bg-[#0c0d10] px-3 py-2.5 text-xs text-zinc-400">
            <div>Aceita: <span className="font-mono text-zinc-300">01:30</span>, <span className="font-mono text-zinc-300">01:30.500</span>, <span className="font-mono text-zinc-300">00:01:30</span></div>
            <div className="mt-1 flex items-center justify-between">
              <span>Duração total da faixa:</span>
              <span className="font-mono text-zinc-200">
                {durationMs ? formatTimestamp(durationMs, true) : 'Desconhecida'}
              </span>
            </div>
            {previewValidation.valid && previewValidation.segmentDurationMs !== null && (
              <div className="mt-1 flex items-center justify-between text-emerald-400">
                <span>Duração do trecho reproduzido:</span>
                <span className="font-mono font-medium">
                  {(previewValidation.segmentDurationMs / 1000).toFixed(
                    previewValidation.segmentDurationMs % 1000 === 0 ? 0 : 2
                  )}s
                </span>
              </div>
            )}
          </div>

          {(error || (!previewValidation.valid && previewValidation.error)) && (
            <p className="rounded border border-red-900/60 bg-red-950/40 px-3 py-2 text-xs text-red-300">
              {error || previewValidation.error}
            </p>
          )}

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() => {
                setStartText('');
                setEndText('');
                setError(null);
              }}
              className="text-xs text-zinc-400 hover:text-zinc-200"
            >
              Limpar (tocar inteira)
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving || !previewValidation.valid}
                className="rounded bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50"
              >
                {saving ? 'Salvando...' : 'Salvar intervalo'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
