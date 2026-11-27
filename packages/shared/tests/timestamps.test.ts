import { describe, expect, it } from 'vitest';
import { formatTimestamp, parseTimestamp, validateClipRange } from '../src/timestamps.js';

describe('timestamps', () => {
  it('parses MM:SS, MM:SS.mmm, HH:MM:SS, and numeric seconds', () => {
    expect(parseTimestamp('01:00')).toBe(60000);
    expect(parseTimestamp('01:13')).toBe(73000);
    expect(parseTimestamp('01:30.500')).toBe(90500);
    expect(parseTimestamp('00:01:30')).toBe(90000);
    expect(parseTimestamp('01:02:03.25')).toBe(3723250);
    expect(parseTimestamp('45')).toBe(45000);
    expect(parseTimestamp('')).toBeNull();
    expect(parseTimestamp(null)).toBeNull();
  });

  it('rejects malformed timestamps', () => {
    expect(() => parseTimestamp('01:75')).toThrow();
    expect(() => parseTimestamp('abc')).toThrow();
    expect(() => parseTimestamp('01:02:03:04')).toThrow();
  });

  it('formats timestamps consistently', () => {
    expect(formatTimestamp(60000)).toBe('01:00');
    expect(formatTimestamp(90500, true)).toBe('01:30.500');
    expect(formatTimestamp(3661000)).toBe('01:01:01');
  });

  it('validates clip ranges against start/end ordering and track duration', () => {
    expect(validateClipRange(60000, 73000, 180000)).toEqual({
      valid: true,
      startMs: 60000,
      endMs: 73000,
      segmentDurationMs: 13000,
    });

    const reversed = validateClipRange(80000, 60000, 180000);
    expect(reversed.valid).toBe(false);
    expect(reversed.error).toContain('menor');

    const overflow = validateClipRange(10000, 200000, 180000);
    expect(overflow.valid).toBe(false);
    expect(overflow.error).toContain('ultrapassa');

    const startOverflow = validateClipRange(180000, null, 180000);
    expect(startOverflow.valid).toBe(false);
  });
});
