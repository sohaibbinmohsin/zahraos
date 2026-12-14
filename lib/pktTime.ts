/**
 * Pakistan Standard Time for drive deadlines.
 *
 * Asia/Karachi is UTC+5 all year (no daylight saving), so a fixed offset
 * converts wall-clock PKT to a UTC instant without depending on the browser
 * timezone. Date-only strings such as "2026-12-14" parse as midnight UTC,
 * which is 5:00 AM PKT — that is the bug this module replaces.
 */

export const PKT_TIME_ZONE = "Asia/Karachi";
export const DEFAULT_PKT_DEADLINE_TIME = "23:59";

const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function isPktClockTime(value: string): boolean {
  return TIME_RE.test(value);
}

/** Use 11:59 PM when the time field is empty or not a clock time. */
export function resolvePktDeadlineTime(time?: string | null): string {
  return time && TIME_RE.test(time) ? time : DEFAULT_PKT_DEADLINE_TIME;
}

/**
 * Interpret `date` (YYYY-MM-DD) and `time` (HH:MM) as Asia/Karachi and return
 * the matching UTC instant. An empty time becomes 23:59 PKT.
 */
export function pktDateTimeToUtcIso(date: string, time?: string | null): string | undefined {
  const dateMatch = DATE_RE.exec(date);
  if (!dateMatch) return undefined;
  const resolved = resolvePktDeadlineTime(time);
  const timeMatch = TIME_RE.exec(resolved);
  if (!timeMatch) return undefined;

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;

  const utcMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0) - PKT_OFFSET_MS;
  const instant = new Date(utcMs);
  const wall = new Date(instant.getTime() + PKT_OFFSET_MS).toISOString();
  // Date.UTC rolls invalid calendar days (31 Feb) forward. Reject those.
  if (wall.slice(0, 10) !== date || wall.slice(11, 16) !== resolved) return undefined;
  return instant.toISOString();
}

/** Calendar date and clock time of a stored instant, in Asia/Karachi. */
export function utcIsoToPktParts(iso?: string | null): { date: string; time: string } | null {
  if (!iso) return null;
  const instant = new Date(iso);
  if (Number.isNaN(instant.getTime())) return null;
  const wall = new Date(instant.getTime() + PKT_OFFSET_MS).toISOString();
  return { date: wall.slice(0, 10), time: wall.slice(11, 16) };
}

/** "14 Dec 2026, 11:59 PM PKT" */
export function formatPktDeadline(iso?: string | null): string | null {
  const parts = utcIsoToPktParts(iso);
  if (!parts) return null;
  const [, monthStr, dayStr] = parts.date.split("-");
  const month = Number(monthStr);
  const day = Number(dayStr);
  const [hourStr, minute] = parts.time.split(":");
  const hour = Number(hourStr);
  if (!MONTHS[month - 1] || Number.isNaN(day) || Number.isNaN(hour)) return null;
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  const ampm = hour < 12 ? "AM" : "PM";
  const year = parts.date.slice(0, 4);
  return `${day} ${MONTHS[month - 1]} ${year}, ${hour12}:${minute} ${ampm} PKT`;
}
