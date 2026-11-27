import { describe, expect, it } from 'vitest';
import { formatTimestamp, parseTimestamp, validateClipRange } from '@music-discord/shared';

describe('web panel timestamp & validation helpers', () => {
  it('validates user input segment ranges identically to backend', () => {
    const start = parseTimestamp('01:00');
    const end = parseTimestamp('01:13');
    const check = validateClipRange(start, end, 240000);
    expect(check.valid).toBe(true);
    expect(check.segmentDurationMs).toBe(13000);
    expect(formatTimestamp(check.startMs)).toBe('01:00');
    expect(formatTimestamp(check.endMs)).toBe('01:13');
  });
});
