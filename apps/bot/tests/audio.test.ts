import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  SegmentClock,
  buildFfmpegArgs,
  computeGradualVolumeSteps,
  spawnFfmpegPcmStream,
} from '../src/audio/ffmpegPipeline.js';
import { canHandleExternalMediaUrl, detectYtdlpPath } from '../src/audio/localYtdlp.js';

describe('bot audio pipeline', () => {
  it('builds ffmpeg args with exact start and end segment duration and audio filter', () => {
    const args = buildFfmpegArgs({
      inputUrl: 'https://cdn.example.com/track.mp3',
      startMs: 60000,
      endMs: 73000,
      filter: 'bassboost',
    });

    expect(args).toContain('-reconnect');
    const ssIdx = args.indexOf('-ss');
    expect(ssIdx).toBeGreaterThan(-1);
    expect(args[ssIdx + 1]).toBe('60.000');

    const tIdx = args.indexOf('-t');
    expect(tIdx).toBeGreaterThan(-1);
    expect(args[tIdx + 1]).toBe('13.000');

    const afIdx = args.indexOf('-af');
    expect(afIdx).toBeGreaterThan(-1);
    expect(args[afIdx + 1]).toContain('bass=');
    expect(args.slice(-2)).toEqual(['s16le', 'pipe:1']);
  });

  it('includes internal auth headers for private stored audio streams', () => {
    const args = buildFfmpegArgs({
      inputUrl: 'http://localhost:4000/api/internal/media?path=g1/a.wav',
      headers: { 'x-bot-secret': 'secret-123' },
    });
    const hIdx = args.indexOf('-headers');
    expect(hIdx).toBeGreaterThan(-1);
    expect(args[hIdx + 1]).toContain('x-bot-secret: secret-123');
  });

  it('computes gradual volume ramp steps smoothly', () => {
    const up = computeGradualVolumeSteps(20, 80, 6);
    expect(up).toHaveLength(6);
    expect(up[0]).toBe(30);
    expect(up[up.length - 1]).toBe(80);

    const down = computeGradualVolumeSteps(100, 50, 5);
    expect(down).toEqual([90, 80, 70, 60, 50]);
  });

  it('tracks segment playback clock accurately across pause and resume', () => {
    const clock = new SegmentClock(60000, 73000);
    clock.start(1000);
    expect(clock.getTrackPositionMs(6000)).toBe(65000);
    expect(clock.getRemainingSegmentMs(6000)).toBe(8000);

    clock.pause(6000);
    // While paused, elapsed does not advance
    expect(clock.getTrackPositionMs(20000)).toBe(65000);
    expect(clock.getRemainingSegmentMs(20000)).toBe(8000);

    clock.start(20000);
    expect(clock.getTrackPositionMs(28000)).toBe(73000);
    expect(clock.getRemainingSegmentMs(28000)).toBe(0);
  });

  it('extracts exact segment PCM duration via real FFmpeg process', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'md-bot-audio-'));
    const wavPath = path.join(tmpDir, 'sine3s.wav');

    // Create 3-second 48kHz stereo 16-bit PCM WAV (576,000 bytes PCM + 44 header)
    const sampleRate = 48000;
    const channels = 2;
    const bytesPerSample = 2;
    const durationSec = 3;
    const dataSize = sampleRate * channels * bytesPerSample * durationSec;
    const wav = Buffer.alloc(44 + dataSize);
    wav.write('RIFF', 0, 'ascii');
    wav.writeUInt32LE(36 + dataSize, 4);
    wav.write('WAVE', 8, 'ascii');
    wav.write('fmt ', 12, 'ascii');
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(channels, 22);
    wav.writeUInt32LE(sampleRate, 24);
    wav.writeUInt32LE(sampleRate * channels * bytesPerSample, 28);
    wav.writeUInt16LE(channels * bytesPerSample, 32);
    wav.writeUInt16LE(16, 34);
    wav.write('data', 36, 'ascii');
    wav.writeUInt32LE(dataSize, 40);
    fs.writeFileSync(wavPath, wav);

    try {
      const proc = spawnFfmpegPcmStream('ffmpeg', {
        inputUrl: wavPath,
        startMs: 500,
        endMs: 1500,
      });

      const chunks: Buffer[] = [];
      proc.stdout.on('data', (c: Buffer) => chunks.push(c));
      const exitCode = await new Promise<number | null>((resolve) => {
        proc.on('close', resolve);
      });

      expect(exitCode).toBe(0);
      const totalBytes = Buffer.concat(chunks).length;
      // 1.000s * 48000 * 2 * 2 = 192,000 bytes (allow small frame rounding tolerance)
      expect(totalBytes).toBeGreaterThanOrEqual(190000);
      expect(totalBytes).toBeLessThanOrEqual(194000);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('recognizes external media URLs and handles ytdlp path probing safely', () => {
    expect(canHandleExternalMediaUrl('https://youtu.be/IzLqCzYqNfQ')).toBe(true);
    expect(canHandleExternalMediaUrl('https://music.youtube.com/watch?v=abc')).toBe(true);
    expect(canHandleExternalMediaUrl('https://soundcloud.com/artist/track')).toBe(true);
    expect(canHandleExternalMediaUrl('https://open.spotify.com/track/123')).toBe(false);
    expect(typeof detectYtdlpPath('')).toBe('string');
  });
});
