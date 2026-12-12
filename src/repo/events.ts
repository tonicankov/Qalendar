import { bump, exec, nowIso, select, uuid } from "../db";
import { addDays, parseLocal, toDay } from "../domain/dates";
import { expand, exdateList, Occurrence, truncateRrule } from "../domain/recurrence";

export interface Category {
  id: string;
  name: string;
  color: string;
  sort_order: number;
}

export interface EventRow {
  id: string;
  title: string;
  start_at: string;
  end_at: string;
  all_day: number;
  location: string | null;
  notes: string | null;
  category_id: string | null;
  rrule: string | null;
  exdates: string | null;
  reminder_minutes: number | null;
  counts_as_contact: number;
}

export interface EventFull extends EventRow {
  contactIds: string[];
}

export interface OccurrenceFull extends Occurrence {
  event: EventFull;
}

export async function listCategories(): Promise<Category[]> {
  return select<Category>("SELECT * FROM categories ORDER BY sort_order, name");
}

export async function saveCategory(c: Partial<Category> & { name: string; color: string }): Promise<void> {
  const now = nowIso();
  if (c.id) {
    await exec("UPDATE categories SET name=$1, color=$2, updated_at=$3 WHERE id=$4", [c.name, c.color, now, c.id]);
  } else {
    await exec(
      "INSERT INTO categories (id, name, color, sort_order, created_at, updated_at) VALUES ($1,$2,$3,(SELECT COALESCE(MAX(sort_order),0)+1 FROM categories),$4,$4)",
      [uuid(), c.name, c.color, now],
    );
  }
  bump();
}

export async function deleteCategory(id: string): Promise<void> {
  await exec("DELETE FROM categories WHERE id=$1", [id]);
  bump();
}

export async function listEvents(): Promise<EventFull[]> {
  const rows = await select<EventRow>("SELECT * FROM events ORDER BY start_at");
  const links = await select<{ event_id: string; contact_id: string }>("SELECT event_id, contact_id FROM event_contacts");
  const map = new Map<string, string[]>();
  for (const l of links) {
    if (!map.has(l.event_id)) map.set(l.event_id, []);
    map.get(l.event_id)!.push(l.contact_id);
  }
  return rows.map((r) => ({ ...r, contactIds: map.get(r.id) ?? [] }));
}

/** All occurrences overlapping [from, to), sorted by start. */
export function occurrences(events: EventFull[], from: string, to: string): OccurrenceFull[] {
  const out: OccurrenceFull[] = [];
  for (const e of events) for (const o of expand(e, from, to)) out.push({ ...o, event: e });
  return out.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
}

export interface EventInput {
  id?: string;
  title: string;
  start_at: string;
  end_at: string;
  all_day: boolean;
  location: string;
  notes: string;
  category_id: string | null;
  rrule: string | null;
  exdates?: string | null;
  reminder_minutes: number | null;
  counts_as_contact: boolean;
  contactIds: string[];
}

export async function saveEvent(e: EventInput): Promise<string> {
  const now = nowIso();
  const id = e.id ?? uuid();
  const params = [
    e.title.trim() || "(untitled)",
    e.start_at,
    e.end_at,
    e.all_day ? 1 : 0,
    e.location.trim() || null,
    e.notes.trim() || null,
    e.category_id,
    e.rrule,
    e.exdates ?? null,
    e.reminder_minutes,
    e.counts_as_contact ? 1 : 0,
    now,
    id,
  ];
  if (e.id) {
    await exec(
      `UPDATE events SET title=$1, start_at=$2, end_at=$3, all_day=$4, location=$5, notes=$6, category_id=$7,
       rrule=$8, exdates=$9, reminder_minutes=$10, counts_as_contact=$11, updated_at=$12 WHERE id=$13`,
      params,
    );
  } else {
    await exec(
      `INSERT INTO events (title, start_at, end_at, all_day, location, notes, category_id, rrule, exdates,
       reminder_minutes, counts_as_contact, created_at, updated_at, id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$12,$13)`,
      params,
    );
  }
  await exec("DELETE FROM event_contacts WHERE event_id = $1", [id]);
  for (const c of e.contactIds) {
    await exec("INSERT OR IGNORE INTO event_contacts (event_id, contact_id) VALUES ($1,$2)", [id, c]);
  }
  bump();
  return id;
}

export async function deleteEvent(id: string): Promise<void> {
  await exec("DELETE FROM events WHERE id = $1", [id]);
  bump();
}

export async function addExdate(ev: EventRow, occurrenceStart: string): Promise<void> {
  const list = exdateList(ev);
  if (!list.includes(occurrenceStart)) list.push(occurrenceStart);
  await exec("UPDATE events SET exdates = $1, updated_at = $2 WHERE id = $3", [list.join(","), nowIso(), ev.id]);
  bump();
}

/** Deletes a repeating event from this occurrence onward; earlier occurrences stay. */
export async function deleteSeriesFrom(ev: EventRow, occurrenceStart: string): Promise<void> {
  const day = occurrenceStart.slice(0, 10);
  if (day <= ev.start_at.slice(0, 10)) return deleteEvent(ev.id);
  await exec("UPDATE events SET rrule = $1, updated_at = $2 WHERE id = $3", [
    truncateRrule(ev.rrule ?? "FREQ=DAILY", day),
    nowIso(),
    ev.id,
  ]);
  bump();
}

export type SeriesScope = "one" | "following" | "all";

/**
 * Saves an edit made on one occurrence of a recurring event.
 * `edited` holds the form values with start/end of the edited occurrence.
 */
export async function saveSeriesEdit(
  series: EventFull,
  occurrenceStart: string,
  edited: EventInput,
  scope: SeriesScope,
): Promise<void> {
  if (scope === "one") {
    await addExdate(series, occurrenceStart);
    await saveEvent({ ...edited, id: undefined, rrule: null, exdates: null });
    return;
  }
  if (scope === "following") {
    if (occurrenceStart.slice(0, 10) <= series.start_at.slice(0, 10)) {
      return saveSeriesEdit(series, occurrenceStart, edited, "all");
    }
    await exec("UPDATE events SET rrule = $1, updated_at = $2 WHERE id = $3", [
      truncateRrule(series.rrule ?? "FREQ=DAILY", occurrenceStart.slice(0, 10)),
      nowIso(),
      series.id,
    ]);
    await saveEvent({ ...edited, id: undefined, exdates: null });
    return;
  }
  // "all": keep the series' first date, apply the edited time of day and duration.
  const seriesDay = series.start_at.slice(0, 10);
  const shiftDays = Math.round(
    (parseLocal(edited.start_at.slice(0, 10)).getTime() - parseLocal(occurrenceStart.slice(0, 10)).getTime()) /
      86_400_000,
  );
  const newStartDay = addDays(seriesDay, shiftDays);
  const spanDays = Math.round(
    (parseLocal(edited.end_at.slice(0, 10)).getTime() - parseLocal(edited.start_at.slice(0, 10)).getTime()) /
      86_400_000,
  );
  const startTime = edited.all_day ? "" : edited.start_at.slice(10);
  const endTime = edited.all_day ? "" : edited.end_at.slice(10);
  await saveEvent({
    ...edited,
    id: series.id,
    start_at: newStartDay + startTime,
    end_at: addDays(newStartDay, spanDays) + endTime,
    exdates: shiftDays === 0 ? series.exdates : null,
  });
}

export function todayRange(today: string): [string, string] {
  return [today, addDays(today, 1)];
}

export function dayOf(local: string): string {
  return local.slice(0, 10);
}

export function nowLocal(): string {
  const d = new Date();
  return `${toDay(d)}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
