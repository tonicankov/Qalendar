// Date helpers. Calendar days are "YYYY-MM-DD" strings in local time.

export function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export function toDay(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function toLocalDateTime(d: Date): string {
  return `${toDay(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Parses "YYYY-MM-DD" as a local date at midnight. */
export function parseDay(day: string): Date {
  const [y, m, d] = day.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** Parses "YYYY-MM-DDTHH:MM" (or a plain day) as local time. */
export function parseLocal(s: string): Date {
  if (s.length <= 10) return parseDay(s);
  const [date, time] = s.split("T");
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  return new Date(y, m - 1, d, hh || 0, mm || 0);
}

export function addDays(day: string, n: number): string {
  const d = parseDay(day);
  d.setDate(d.getDate() + n);
  return toDay(d);
}

/** Whole days from a to b (b - a). */
export function daysBetween(a: string, b: string): number {
  const ms = parseDay(b).getTime() - parseDay(a).getTime();
  return Math.round(ms / 86_400_000);
}

/**
 * The "logical" today: before `dayStartHour` (e.g. 04:00) it is still yesterday,
 * so ticking items after midnight counts for the evening before.
 */
export function logicalToday(now: Date, dayStartHour: number): string {
  const shifted = new Date(now.getTime() - dayStartHour * 3_600_000);
  return toDay(shifted);
}

/** 0 = Monday ... 6 = Sunday */
export function weekdayIndex(day: string): number {
  return (parseDay(day).getDay() + 6) % 7;
}

export function startOfWeek(day: string): string {
  return addDays(day, -weekdayIndex(day));
}

export function startOfMonth(day: string): string {
  return `${day.slice(0, 7)}-01`;
}

export function endOfMonth(day: string): string {
  const d = parseDay(startOfMonth(day));
  d.setMonth(d.getMonth() + 1);
  d.setDate(0);
  return toDay(d);
}

/** Inclusive list of days from a to b. */
export function dayRange(a: string, b: string): string[] {
  const out: string[] = [];
  for (let d = a; d <= b; d = addDays(d, 1)) out.push(d);
  return out;
}

export function minDay(a: string, b: string): string {
  return a < b ? a : b;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function formatDay(day: string): string {
  const d = parseDay(day);
  return `${WEEKDAYS[weekdayIndex(day)]} ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export function formatShort(day: string): string {
  const d = parseDay(day);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

export function formatTime(local: string): string {
  return local.length > 10 ? local.slice(11, 16) : "";
}

/** European numeric date: 07-12-2026 */
export function formatNumeric(day: string): string {
  if (!day) return "";
  return `${day.slice(8, 10)}-${day.slice(5, 7)}-${day.slice(0, 4)}`;
}

/** Parses dd-mm-yyyy (also / or . separators, 2-digit year) into YYYY-MM-DD, or null. */
export function parseNumeric(text: string): string | null {
  const m = text.trim().match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2}|\d{4})$/);
  if (!m) return null;
  const d = Number(m[1]);
  const mo = Number(m[2]);
  let y = Number(m[3]);
  if (y < 100) y += 2000;
  const date = new Date(y, mo - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null;
  return toDay(date);
}

/** Parses "9", "930", "9:30", "09.30" into "HH:MM" (24 h), or null. */
export function parseTime(text: string): string | null {
  const t = text.trim().replace(".", ":");
  let h: number;
  let m: number;
  let mm = t.match(/^(\d{1,2}):(\d{2})$/);
  if (mm) {
    h = Number(mm[1]);
    m = Number(mm[2]);
  } else if ((mm = t.match(/^(\d{1,2})$/))) {
    h = Number(mm[1]);
    m = 0;
  } else if ((mm = t.match(/^(\d{1,2})(\d{2})$/))) {
    h = Number(mm[1]);
    m = Number(mm[2]);
  } else return null;
  if (h > 23 || m > 59) return null;
  return `${pad(h)}:${pad(m)}`;
}

export { WEEKDAYS, MONTHS };
