// Daily checklist rules (FR-CHK). Pure functions, unit-tested.
import { addDays, dayRange, weekdayIndex } from "./dates";

export interface ChecklistItem {
  id: string;
  title: string;
  note: string | null;
  group_name: string | null;
  points: number; // 1..5
  weekdays: number; // bitmask, bit 0 = Monday; 0 = one-off on active_from only
  sort_order: number;
  active_from: string;
  retired_at: string | null;
  skip_days?: string | null; // comma-separated days deleted from a repeating item
}

export interface Completion {
  item_id: string;
  day: string;
  score: number; // 0..points
  completed_at: string | null;
  skipped?: number; // 1 = not done and moved to the next day (still counts as 0 on this day)
}

export const ALL_WEEKDAYS = 127;

/** Is the item part of the checklist on this day? */
export function isActiveOn(item: ChecklistItem, day: string): boolean {
  if (item.skip_days && item.skip_days.split(",").includes(day)) return false;
  if (item.weekdays === 0) return day === item.active_from && !(item.retired_at && day >= item.retired_at);
  if (day < item.active_from) return false;
  if (item.retired_at && day >= item.retired_at) return false;
  return (item.weekdays & (1 << weekdayIndex(day))) !== 0;
}

export function itemsForDay(items: ChecklistItem[], day: string): ChecklistItem[] {
  return items.filter((i) => isActiveOn(i, day)).sort((a, b) => a.sort_order - b.sort_order);
}

export interface Score {
  earned: number;
  possible: number;
  pct: number | null; // 0..1, null when nothing was scheduled
}

function completionKey(itemId: string, day: string) {
  return `${itemId}|${day}`;
}

export function indexCompletions(completions: Completion[]): Map<string, Completion> {
  const m = new Map<string, Completion>();
  for (const c of completions) m.set(completionKey(c.item_id, c.day), c);
  return m;
}

export function scoreFor(map: Map<string, Completion>, itemId: string, day: string): number {
  return map.get(completionKey(itemId, day))?.score ?? 0;
}

export function isSkipped(map: Map<string, Completion>, itemId: string, day: string): boolean {
  return !!map.get(completionKey(itemId, day))?.skipped;
}

/** Points earned / possible over an inclusive day range. */
export function scoreRange(
  items: ChecklistItem[],
  completions: Completion[],
  from: string,
  to: string,
): Score {
  const map = indexCompletions(completions);
  let earned = 0;
  let possible = 0;
  for (const day of dayRange(from, to)) {
    for (const item of items) {
      if (!isActiveOn(item, day)) continue;
      possible += item.points;
      earned += Math.min(item.points, scoreFor(map, item.id, day));
    }
  }
  return { earned, possible, pct: possible > 0 ? earned / possible : null };
}

/**
 * Consecutive scheduled days, ending today, on which the item got full points.
 * Today counts only once it is done, so an unfinished today does not break the streak.
 */
export function streak(item: ChecklistItem, completions: Completion[], today: string): number {
  const map = indexCompletions(completions);
  let count = 0;
  let day = today;
  let first = true;
  for (let guard = 0; guard < 3660; guard++) {
    if (day < item.active_from) break;
    if (isActiveOn(item, day)) {
      const full = scoreFor(map, item.id, day) >= item.points;
      if (full) count++;
      else if (!first) break;
    }
    first = false;
    day = addDays(day, -1);
  }
  return count;
}

export function weekdaysLabel(mask: number): string {
  if (mask === 0) return "Only once";
  if (mask === ALL_WEEKDAYS) return "Every day";
  if (mask === 0b0011111) return "Weekdays";
  if (mask === 0b1100000) return "Weekends";
  const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  return names.filter((_, i) => mask & (1 << i)).join(", ");
}
