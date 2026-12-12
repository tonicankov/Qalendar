import { bump, exec, nowIso, select, uuid } from "../db";
import { ChecklistItem, Completion, isActiveOn } from "../domain/checklist";
import { addDays } from "../domain/dates";

export async function listItems(): Promise<ChecklistItem[]> {
  return select<ChecklistItem>("SELECT * FROM checklist_items ORDER BY sort_order, created_at");
}

export async function listCompletions(from: string, to: string): Promise<Completion[]> {
  return select<Completion>("SELECT * FROM checklist_completions WHERE day >= $1 AND day <= $2", [from, to]);
}

export interface ItemInput {
  id?: string;
  title: string;
  note: string;
  group_name: string;
  points: number;
  weekdays: number; // 0 = only on `day`
  day?: string; // the day a one-off item is for (defaults to today)
}

/**
 * Creates or edits an item. A change to points or weekdays on an item that already
 * has history retires the old version and starts a new one today, so past days keep
 * the totals they had (FR-CHK-04).
 */
export async function saveItem(input: ItemInput, today: string): Promise<void> {
  const now = nowIso();
  const points = Math.min(5, Math.max(1, Math.round(input.points)));
  const note = input.note.trim() || null;
  const group = input.group_name.trim() || null;
  if (!input.id) {
    await exec(
      `INSERT INTO checklist_items (id, title, note, group_name, points, weekdays, sort_order, active_from, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,(SELECT COALESCE(MAX(sort_order),0)+1 FROM checklist_items),$7,$8,$8)`,
      [uuid(), input.title.trim(), note, group, points, input.weekdays, input.day ?? today, now],
    );
    bump();
    return;
  }
  const [old] = await select<ChecklistItem>("SELECT * FROM checklist_items WHERE id = $1", [input.id]);
  if (!old) return;
  const scoringChanged = old.points !== points || old.weekdays !== input.weekdays;
  // Past days already counted this item (done or not), so keep their totals intact.
  // One-off items live on a single day and are always edited in place.
  const hasHistory = old.active_from < today && old.weekdays !== 0;
  if (scoringChanged && hasHistory) {
    const newId = uuid();
    await exec(
      `INSERT INTO checklist_items (id, title, note, group_name, points, weekdays, sort_order, active_from, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9)`,
      [newId, input.title.trim(), note, group, points, input.weekdays, old.sort_order, today, now],
    );
    await exec("UPDATE checklist_items SET retired_at = $1, updated_at = $2 WHERE id = $3", [today, now, old.id]);
    // Move today's score (if any) to the new version, capped at its points.
    await exec(
      "UPDATE checklist_completions SET item_id = $1, score = MIN(score, $2) WHERE item_id = $3 AND day >= $4",
      [newId, points, old.id, today],
    );
  } else {
    await exec(
      "UPDATE checklist_items SET title=$1, note=$2, group_name=$3, points=$4, weekdays=$5, updated_at=$6 WHERE id=$7",
      [input.title.trim(), note, group, points, input.weekdays, now, old.id],
    );
    // A one-off item turned recurring keeps its first day; a recurring one emptied becomes a one-off today.
    const activeFrom = old.weekdays !== 0 && input.weekdays === 0 ? today : old.active_from;
    await exec("UPDATE checklist_items SET active_from = $1 WHERE id = $2", [activeFrom, old.id]);
    await exec("UPDATE checklist_completions SET score = MIN(score, $1) WHERE item_id = $2", [points, old.id]);
  }
  bump();
}

/** Deletes an item completely, with all its scores. Used for one-off items. */
export async function deleteItem(item: ChecklistItem): Promise<void> {
  await exec("DELETE FROM checklist_completions WHERE item_id = $1", [item.id]);
  await exec("DELETE FROM checklist_items WHERE id = $1", [item.id]);
  bump();
}

/** Deletes one day of a repeating item; every other day is untouched. */
export async function deleteItemDay(item: ChecklistItem, day: string): Promise<void> {
  const days = (item.skip_days ?? "").split(",").filter(Boolean);
  if (!days.includes(day)) days.push(day);
  await exec("UPDATE checklist_items SET skip_days = $1, updated_at = $2 WHERE id = $3", [days.join(","), nowIso(), item.id]);
  await exec("DELETE FROM checklist_completions WHERE item_id = $1 AND day = $2", [item.id, day]);
  bump();
}

/** Deletes a repeating item from `day` onward. Days before `day` keep it and their scores. */
export async function deleteItemFrom(item: ChecklistItem, day: string): Promise<void> {
  if (day <= item.active_from) return deleteItem(item);
  const until = item.retired_at && item.retired_at < day ? item.retired_at : day;
  await exec("UPDATE checklist_items SET retired_at = $1, updated_at = $2 WHERE id = $3", [until, nowIso(), item.id]);
  await exec("DELETE FROM checklist_completions WHERE item_id = $1 AND day >= $2", [item.id, day]);
  bump();
}

export async function setScore(itemId: string, day: string, score: number): Promise<void> {
  if (score <= 0) {
    await exec("DELETE FROM checklist_completions WHERE item_id = $1 AND day = $2", [itemId, day]);
  } else {
    await exec(
      `INSERT INTO checklist_completions (item_id, day, score, completed_at) VALUES ($1,$2,$3,$4)
       ON CONFLICT(item_id, day) DO UPDATE SET score = excluded.score, completed_at = excluded.completed_at, skipped = 0`,
      [itemId, day, Math.round(score), nowIso()],
    );
  }
  bump();
}

export async function reorder(ids: string[]): Promise<void> {
  for (let i = 0; i < ids.length; i++) {
    await exec("UPDATE checklist_items SET sort_order = $1 WHERE id = $2", [i + 1, ids[i]]);
  }
  bump();
}

/**
 * "X" on an undone item: it stays on `day` with whatever points it earned (often 0; the
 * day's total still includes it) and is carried to the next day. If the item is not already
 * scheduled the next day, a one-off copy is added there.
 */
export async function postponeItem(item: ChecklistItem, day: string): Promise<void> {
  const next = addDays(day, 1);
  await exec(
    `INSERT INTO checklist_completions (item_id, day, score, completed_at, skipped) VALUES ($1,$2,0,NULL,1)
     ON CONFLICT(item_id, day) DO UPDATE SET skipped = 1`,
    [item.id, day],
  );
  if (!isActiveOn(item, next)) {
    const now = nowIso();
    await exec(
      `INSERT INTO checklist_items (id, title, note, group_name, points, weekdays, sort_order, active_from, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,0,$6,$7,$8,$8)`,
      [uuid(), item.title, item.note, item.group_name, item.points, item.sort_order, next, now],
    );
  }
  bump();
}

/** Undo an X: clears the mark and removes the untouched copy it added on the next day. */
export async function unskip(item: ChecklistItem, day: string): Promise<void> {
  const next = addDays(day, 1);
  await exec("DELETE FROM checklist_completions WHERE item_id = $1 AND day = $2 AND skipped = 1", [item.id, day]);
  await exec(
    `DELETE FROM checklist_items
     WHERE weekdays = 0 AND active_from = $1 AND title = $2 AND points = $3 AND id <> $4
       AND id NOT IN (SELECT item_id FROM checklist_completions)`,
    [next, item.title, item.points, item.id],
  );
  bump();
}
