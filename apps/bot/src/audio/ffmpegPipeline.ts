import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import type { AudioFilter } from '@music-discord/shared';

export const AUDIO_FILTER_MAP: Record<AudioFilter, string | null> = {
  off: null,
  bassboost: 'bass=g=8:f=110:w=0.6',
  nightcore: 'asetrate=48000*1.2,aresample=48000',
  vaporwave: 'asetrate=48000*0.85,aresample=48000',
  '8d': 'apulsator=hz=0.125',
  karaoke: 'stereotools=mlev=0.015625',
};

export interface FfmpegArgsOptions {
  inputUrl: string;
  startMs?: number | null;
  endMs?: number | null;
  headers?: Record<string, string>;
  filter?: AudioFilter;
}

/**
 * Builds deterministic FFmpeg arguments that output raw 48kHz stereo PCM
 * restricted strictly to [startMs, endMs] when configured, with optional audio filter.
 */
export function buildFfmpegArgs(options: FfmpegArgsOptions): string[] {
  const args: string[] = ['-hide_banner', '-loglevel', 'error'];

  const isHttp = /^https?:\/\//i.test(options.inputUrl);
  if (isHttp) {
    args.push(
      '-reconnect',
      '1',
      '-reconnect_streamed',
      '1',
      '-reconnect_delay_max',
      '5'
    );
    if (options.headers && Object.keys(options.headers).length > 0) {
      const headerStr = Object.entries(options.headers)
        .map(([k, v]) => `${k}: ${v}`)
        .join('\r\n');
      args.push('-headers', `${headerStr}\r\n`);
    }
  }

  const startMs = options.startMs ?? 0;
  if (startMs > 0) {
    args.push('-ss', (startMs / 1000).toFixed(3));
  }

  args.push('-i', options.inputUrl);

  if (options.endMs !== null && options.endMs !== undefined && options.endMs > startMs) {
    const durationSec = (options.endMs - startMs) / 1000;
    args.push('-t', durationSec.toFixed(3));
  }

  const af = options.filter ? AUDIO_FILTER_MAP[options.filter] : null;
  if (af) {
    args.push('-af', af);
  }

  args.push('-vn', '-ar', '48000', '-ac', '2', '-f', 's16le', 'pipe:1');
  return args;
}

export function spawnFfmpegPcmStream(
  ffmpegPath: string,
  options: FfmpegArgsOptions
): ChildProcessWithoutNullStreams {
  const args = buildFfmpegArgs(options);
  return spawn(ffmpegPath, args, { stdio: ['pipe', 'pipe', 'pipe'] });
}

/**
 * Computes intermediate volume steps for gradual, click-free volume transitions.
 */
export function computeGradualVolumeSteps(
  fromVolume: number,
  toVolume: number,
  steps = 12
): number[] {
  const clampedFrom = Math.max(0, Math.min(150, fromVolume));
  const clampedTo = Math.max(0, Math.min(150, toVolume));
  if (clampedFrom === clampedTo) return [clampedTo];

  const result: number[] = [];
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    result.push(Math.round(clampedFrom + (clampedTo - clampedFrom) * t));
  }
  return result;
}

/**
 * Accurate segment clock accounting for pause/resume cycles.
 */
export class SegmentClock {
  private readonly startOffsetMs: number;
  private readonly endOffsetMs: number | null;
  private accumulatedMs = 0;
  private activeSegmentStartAt: number | null = null;

  constructor(startMs: number | null, endMs: number | null) {
    this.startOffsetMs = startMs ?? 0;
    this.endOffsetMs = endMs ?? null;
  }

  start(now = Date.now()): void {
    if (this.activeSegmentStartAt === null) {
      this.activeSegmentStartAt = now;
    }
  }

  pause(now = Date.now()): void {
    if (this.activeSegmentStartAt !== null) {
      this.accumulatedMs += Math.max(0, now - this.activeSegmentStartAt);
      this.activeSegmentStartAt = null;
    }
  }

  getElapsedSegmentMs(now = Date.now()): number {
    const running =
      this.activeSegmentStartAt !== null ? Math.max(0, now - this.activeSegmentStartAt) : 0;
    return this.accumulatedMs + running;
  }

  getTrackPositionMs(now = Date.now()): number {
    const pos = this.startOffsetMs + this.getElapsedSegmentMs(now);
    if (this.endOffsetMs !== null) {
      return Math.min(this.endOffsetMs, pos);
    }
    return pos;
  }

  getRemainingSegmentMs(now = Date.now()): number | null {
    if (this.endOffsetMs === null) return null;
    const total = Math.max(0, this.endOffsetMs - this.startOffsetMs);
    return Math.max(0, total - this.getElapsedSegmentMs(now));
  }
}
