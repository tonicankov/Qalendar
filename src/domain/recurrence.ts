// Recurrence expansion on local wall-clock times (RFC 5545 RRULE via rrule.js).
// rrule.js works in UTC, so local times are mapped to "floating" UTC dates and back.
import { RRule, Weekday } from "rrule";
import { addDays, formatDay, pad, parseLocal } from "./dates";

export interface SeriesLike {
  start_at: string; // YYYY-MM-DDTHH:MM, or YYYY-MM-DD when all-day
  end_at: string; // same format; all-day end is the inclusive last day
  all_day: number;
  rrule: string | null;
  exdates: string | null;
}

export interface Occurrence {
  start: string;
  end: string;
}

export function toFloating(local: string): Date {
  const d = parseLocal(local);
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()));
}

export function fromFloating(d: Date, allDay: boolean): string {
  const day = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  return allDay ? day : `${day}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

function durationMs(e: SeriesLike): number {
  if (e.all_day) return toFloating(e.end_at).getTime() - toFloating(e.start_at).getTime();
  return Math.max(0, toFloating(e.end_at).getTime() - toFloating(e.start_at).getTime());
}

export function exdateList(e: SeriesLike): string[] {
  return (e.exdates ?? "").split(",").map((s) => s.trim()).filter(Boolean);
}

/** Occurrences whose start lies in [from, to) (local strings or days). */
export function expand(e: SeriesLike, from: string, to: string): Occurrence[] {
  const allDay = !!e.all_day;
  const dur = durationMs(e);
  const make = (start: Date): Occurrence => ({
    start: fromFloating(start, allDay),
    end: fromFloating(new Date(start.getTime() + dur), allDay),
  });
  const fromF = toFloating(from);
  const toF = toFloating(to);
  if (!e.rrule) {
    const s = toFloating(e.start_at);
    const end = new Date(s.getTime() + dur + (allDay ? 86_400_000 : 0));
    // Include events that overlap the window, not only those starting in it.
    return s < toF && end > fromF ? [make(s)] : [];
  }
  let rule: RRule;
  try {
    const opts = RRule.parseString(e.rrule);
    opts.dtstart = toFloating(e.start_at);
    rule = new RRule(opts);
  } catch {
    return [make(toFloating(e.start_at))];
  }
  const skip = new Set(exdateList(e));
  // Start a little early so multi-day occurrences that began before the window show.
  const lookback = new Date(fromF.getTime() - dur - 86_400_000);
  return rule
    .between(lookback, toF, true)
    .map(make)
    .filter((o) => !skip.has(o.start))
    .filter((o) => toFloating(o.end).getTime() + (allDay ? 86_400_000 : 0) > fromF.getTime() || o.start >= from);
}

// ---- building and reading rules for the event form ----

export type Freq = "none" | "daily" | "weekly" | "monthly" | "yearly";

export interface RepeatSpec {
  freq: Freq;
  interval: number;
  weekdays: number[]; // 0 = Monday
  endKind: "never" | "until" | "count";
  until: string; // YYYY-MM-DD
  count: number;
}

const BYDAY = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];

export function defaultRepeat(startDay: string): RepeatSpec {
  const wd = (parseLocal(startDay).getDay() + 6) % 7;
  return { freq: "none", interval: 1, weekdays: [wd], endKind: "never", until: addDays(startDay, 90), count: 10 };
}

export function buildRrule(r: RepeatSpec): string | null {
  if (r.freq === "none") return null;
  const parts = [`FREQ=${r.freq.toUpperCase()}`];
  if (r.interval > 1) parts.push(`INTERVAL=${r.interval}`);
  if (r.freq === "weekly" && r.weekdays.length) {
    parts.push(`BYDAY=${[...r.weekdays].sort().map((i) => BYDAY[i]).join(",")}`);
  }
  if (r.endKind === "until" && r.until) parts.push(`UNTIL=${r.until.replace(/-/g, "")}T235959Z`);
  if (r.endKind === "count" && r.count > 0) parts.push(`COUNT=${r.count}`);
  return parts.join(";");
}

export function parseRrule(rrule: string | null, startDay: string): RepeatSpec {
  const spec = defaultRepeat(startDay);
  if (!rrule) return spec;
  try {
    const o = RRule.parseString(rrule);
    const freqMap: Record<number, Freq> = {
      [RRule.DAILY]: "daily",
      [RRule.WEEKLY]: "weekly",
      [RRule.MONTHLY]: "monthly",
      [RRule.YEARLY]: "yearly",
    };
    spec.freq = freqMap[o.freq as number] ?? "none";
    spec.interval = o.interval ?? 1;
    if (o.byweekday) {
      const list = Array.isArray(o.byweekday) ? o.byweekday : [o.byweekday];
      spec.weekdays = list.map((w: any) =>
        typeof w === "number" ? w : typeof w === "string" ? BYDAY.indexOf(w) : (w as Weekday).weekday,
      );
    }
    if (o.until) {
      spec.endKind = "until";
      spec.until = fromFloating(o.until, true);
    } else if (o.count) {
      spec.endKind = "count";
      spec.count = o.count;
    }
  } catch {
    /* keep defaults */
  }
  return spec;
}

/** Ends a series the day before `day` (for "this and following" edits). */
export function truncateRrule(rrule: string, day: string): string {
  const kept = rrule
    .split(";")
    .filter((p) => !p.startsWith("UNTIL=") && !p.startsWith("COUNT="));
  kept.push(`UNTIL=${addDays(day, -1).replace(/-/g, "")}T235959Z`);
  return kept.join(";");
}

export function describeRepeat(rrule: string | null): string {
  if (!rrule) return "";
  const r = parseRrule(rrule, "2000-01-03");
  if (r.freq === "none") return "";
  const unit = { daily: "day", weekly: "week", monthly: "month", yearly: "year" }[r.freq];
  let text = r.interval > 1 ? `Every ${r.interval} ${unit}s` : `Every ${unit}`;
  if (r.freq === "weekly" && r.weekdays.length) {
    const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    text += ` on ${[...r.weekdays].sort().map((i) => names[i]).join(", ")}`;
  }
  if (r.endKind === "until") text += ` until ${formatDay(r.until)}`;
  if (r.endKind === "count") text += `, ${r.count} times`;
  return text;
}
