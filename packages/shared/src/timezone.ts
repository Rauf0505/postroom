/**
 * Timezone helpers. All scheduling is stored in UTC; users pick local wall-clock
 * times in an IANA timezone (default Asia/Karachi). DST is resolved explicitly.
 */

export interface ZonedParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function isValidIanaTimezone(timeZone: string): boolean {
  if (!timeZone) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

/** Wall-clock parts of an instant in a timezone. */
export function utcToZonedParts(date: Date, timeZone: string): ZonedParts {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const parts = fmt.formatToParts(date);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? '0');
  let hour = get('hour');
  if (hour === 24) hour = 0;
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour,
    minute: get('minute'),
    second: get('second'),
  };
}

function offsetMinutesAt(utcDate: Date, timeZone: string): number {
  const p = utcToZonedParts(utcDate, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - utcDate.getTime()) / 60000);
}

/**
 * Converts a wall-clock local time in an IANA timezone to a UTC instant.
 *
 * - Ambiguous times (DST fall-back) resolve to the earlier instant.
 * - Nonexistent times (DST spring-forward gap) throw, so callers surface a
 *   validation error instead of silently shifting a scheduled post.
 */
export function zonedTimeToUtc(local: Omit<ZonedParts, 'second'> & { second?: number }, timeZone: string): Date {
  if (!isValidIanaTimezone(timeZone)) {
    throw new Error(`Invalid IANA timezone: ${timeZone}`);
  }
  const { year, month, day, hour, minute } = local;
  const second = local.second ?? 0;
  const guess = Date.UTC(year, month - 1, day, hour, minute, second);
  const offset1 = offsetMinutesAt(new Date(guess), timeZone);
  let candidate = guess - offset1 * 60000;
  const offset2 = offsetMinutesAt(new Date(candidate), timeZone);
  if (offset2 !== offset1) {
    candidate = guess - offset2 * 60000;
  }
  // Verify the round-trip. A mismatch means the wall time does not exist.
  const check = utcToZonedParts(new Date(candidate), timeZone);
  if (
    check.year !== year ||
    check.month !== month ||
    check.day !== day ||
    check.hour !== hour ||
    check.minute !== minute
  ) {
    throw new Error(
      `The local time ${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')} ` +
        `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')} does not exist in ${timeZone} (DST gap).`,
    );
  }
  return new Date(candidate);
}

/** Parses a `datetime-local` value (YYYY-MM-DDTHH:mm) in a timezone. */
export function parseLocalDateTime(value: string, timeZone: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!m) throw new Error('Expected a datetime-local value (YYYY-MM-DDTHH:mm).');
  return zonedTimeToUtc(
    {
      year: Number(m[1]),
      month: Number(m[2]),
      day: Number(m[3]),
      hour: Number(m[4]),
      minute: Number(m[5]),
    },
    timeZone,
  );
}

/** Formats an instant for display in a timezone. */
export function formatInTimezone(
  date: Date,
  timeZone: string,
  options: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' },
): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone, ...options }).format(date);
}

/** Formats an instant as a `datetime-local` input value in a timezone. */
export function toDateTimeLocalValue(date: Date, timeZone: string): string {
  const p = utcToZonedParts(date, timeZone);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** Start of the local day containing the instant, as a UTC Date. */
export function startOfLocalDay(date: Date, timeZone: string): Date {
  const p = utcToZonedParts(date, timeZone);
  return zonedTimeToUtc({ year: p.year, month: p.month, day: p.day, hour: 0, minute: 0 }, timeZone);
}
