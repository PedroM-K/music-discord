/**
 * Parses human-entered timestamps such as:
 * - "01:30" (mm:ss)
 * - "01:30.500" (mm:ss.mmm)
 * - "00:01:30" (hh:mm:ss)
 * - "00:01:30.250" (hh:mm:ss.mmm)
 * - "90" or "90.5" (seconds)
 *
 * Returns integer milliseconds, or null if input is empty/whitespace.
 * Throws Error on malformed input.
 */
export function parseTimestamp(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) {
      throw new Error('Timestamp numérico inválido.');
    }
    return Math.round(raw);
  }

  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (!Number.isFinite(seconds) || seconds < 0) {
      throw new Error('Timestamp inválido.');
    }
    return Math.round(seconds * 1000);
  }

  const parts = trimmed.split(':');
  if (parts.length !== 2 && parts.length !== 3) {
    throw new Error(`Formato de tempo inválido "${raw}". Use MM:SS, MM:SS.mmm ou HH:MM:SS.`);
  }

  let hours = 0;
  let minutes = 0;
  let secondsPart = '';

  if (parts.length === 2) {
    if (!/^\d+$/.test(parts[0])) {
      throw new Error(`Minutos inválidos em "${raw}".`);
    }
    minutes = Number(parts[0]);
    secondsPart = parts[1];
  } else {
    if (!/^\d+$/.test(parts[0]) || !/^\d{1,2}$/.test(parts[1])) {
      throw new Error(`Horas ou minutos inválidos em "${raw}".`);
    }
    hours = Number(parts[0]);
    minutes = Number(parts[1]);
    if (minutes >= 60) {
      throw new Error(`Minutos devem ser menores que 60 em "${raw}".`);
    }
    secondsPart = parts[2];
  }

  if (!/^\d{1,2}(\.\d{1,3})?$/.test(secondsPart)) {
    throw new Error(`Segundos inválidos em "${raw}". Use SS ou SS.mmm.`);
  }

  const seconds = Number(secondsPart);
  if (seconds >= 60) {
    throw new Error(`Segundos devem ser menores que 60 em "${raw}".`);
  }

  return Math.round((hours * 3600 + minutes * 60 + seconds) * 1000);
}

/**
 * Formats milliseconds into MM:SS or HH:MM:SS (with optional .mmm).
 */
export function formatTimestamp(ms: number | null | undefined, includeMs = false): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) {
    return '00:00';
  }
  const rounded = Math.round(ms);
  const millis = rounded % 1000;
  const totalSeconds = Math.floor(rounded / 1000);
  const seconds = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const minutes = totalMinutes % 60;
  const hours = Math.floor(totalMinutes / 60);

  const pad2 = (n: number) => String(n).padStart(2, '0');
  const base =
    hours > 0
      ? `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`
      : `${pad2(minutes)}:${pad2(seconds)}`;

  if (includeMs && millis > 0) {
    return `${base}.${String(millis).padStart(3, '0')}`;
  }
  return base;
}

export interface ClipValidationResult {
  valid: boolean;
  startMs: number | null;
  endMs: number | null;
  segmentDurationMs: number | null;
  error?: string;
}

/**
 * Validates startMs / endMs against optional track durationMs.
 */
export function validateClipRange(
  startMs: number | null | undefined,
  endMs: number | null | undefined,
  durationMs?: number | null
): ClipValidationResult {
  const s = startMs ?? null;
  const e = endMs ?? null;

  if (s !== null && (!Number.isFinite(s) || s < 0)) {
    return {
      valid: false,
      startMs: s,
      endMs: e,
      segmentDurationMs: null,
      error: 'O tempo inicial não pode ser negativo.',
    };
  }

  if (e !== null && (!Number.isFinite(e) || e <= 0)) {
    return {
      valid: false,
      startMs: s,
      endMs: e,
      segmentDurationMs: null,
      error: 'O tempo final deve ser maior que zero.',
    };
  }

  const effectiveStart = s ?? 0;

  if (e !== null && effectiveStart >= e) {
    return {
      valid: false,
      startMs: s,
      endMs: e,
      segmentDurationMs: null,
      error: 'O tempo inicial deve ser estritamente menor que o tempo final.',
    };
  }

  if (durationMs !== null && durationMs !== undefined && Number.isFinite(durationMs) && durationMs > 0) {
    if (s !== null && s >= durationMs) {
      return {
        valid: false,
        startMs: s,
        endMs: e,
        segmentDurationMs: null,
        error: `O tempo inicial (${formatTimestamp(s, true)}) ultrapassa a duração da música (${formatTimestamp(durationMs, true)}).`,
      };
    }
    if (e !== null && e > durationMs) {
      return {
        valid: false,
        startMs: s,
        endMs: e,
        segmentDurationMs: null,
        error: `O tempo final (${formatTimestamp(e, true)}) ultrapassa a duração da música (${formatTimestamp(durationMs, true)}).`,
      };
    }
  }

  const segmentDurationMs =
    e !== null
      ? e - effectiveStart
      : durationMs !== null && durationMs !== undefined
        ? Math.max(0, durationMs - effectiveStart)
        : null;

  return {
    valid: true,
    startMs: s,
    endMs: e,
    segmentDurationMs,
  };
}
