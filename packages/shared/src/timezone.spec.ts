import { parseLocalDateTime, zonedTimeToUtc, utcToZonedParts, formatInTimezone, isValidIanaTimezone } from './timezone';

describe('timezone', () => {
  it('validates IANA names', () => {
    expect(isValidIanaTimezone('Asia/Karachi')).toBe(true);
    expect(isValidIanaTimezone('Not/AZone')).toBe(false);
  });

  it('converts a Karachi wall time to UTC (UTC+5, no DST)', () => {
    const d = zonedTimeToUtc({ year: 2026, month: 12, day: 8, hour: 10, minute: 0 }, 'Asia/Karachi');
    expect(d.toISOString()).toBe('2026-12-08T05:00:00.000Z');
    expect(utcToZonedParts(d, 'Asia/Karachi').hour).toBe(10);
  });

  it('parses datetime-local input', () => {
    expect(parseLocalDateTime('2026-07-01T09:30', 'Asia/Karachi').toISOString()).toBe('2026-07-01T04:30:00.000Z');
  });

  it('handles DST differences across the year for New York', () => {
    const winter = zonedTimeToUtc({ year: 2026, month: 1, day: 15, hour: 12, minute: 0 }, 'America/New_York');
    const summer = zonedTimeToUtc({ year: 2026, month: 7, day: 15, hour: 12, minute: 0 }, 'America/New_York');
    expect(winter.toISOString()).toBe('2026-01-15T17:00:00.000Z');
    expect(summer.toISOString()).toBe('2026-07-15T16:00:00.000Z');
  });

  it('rejects non-existent DST gap times instead of silently shifting', () => {
    expect(() => zonedTimeToUtc({ year: 2026, month: 3, day: 8, hour: 2, minute: 30 }, 'America/New_York')).toThrow(/does not exist/);
  });

  it('resolves ambiguous fall-back times to the earlier instant', () => {
    const d = zonedTimeToUtc({ year: 2026, month: 11, day: 1, hour: 1, minute: 30 }, 'America/New_York');
    expect(d.toISOString()).toBe('2026-11-01T05:30:00.000Z');
  });

  it('formats in the requested timezone', () => {
    const d = new Date('2026-12-08T05:00:00Z');
    expect(formatInTimezone(d, 'Asia/Karachi', { hour: '2-digit', minute: '2-digit', hour12: false })).toBe('10:00');
  });
});
