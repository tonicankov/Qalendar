// OS integration: backups, autostart, notifications and the background reminder loop.
import { invoke } from "@tauri-apps/api/core";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { open, save } from "@tauri-apps/plugin-dialog";
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import { bump, exec, nowIso, select } from "./db";
import { addDays, logicalToday, parseLocal, toDay, toLocalDateTime } from "./domain/dates";
import { itemsForDay } from "./domain/checklist";
import { listContacts, withKit } from "./repo/contacts";
import { listEvents, occurrences } from "./repo/events";
import { listCompletions, listItems } from "./repo/checklist";
import { getAllSettings, getSetting, setSetting } from "./repo/settings";

// ---------- backups (FR-DATA-02/03) ----------

const BACKUP_SLOTS = 14;

/** Once per day: copy the database into a rotating set of 14 backups. */
export async function dailyBackup(): Promise<void> {
  const today = toDay(new Date());
  if ((await getSetting("last_backup_day")) === today) return;
  const dayNumber = Math.floor(new Date(today + "T00:00:00Z").getTime() / 86_400_000);
  const slot = `auto-${String(dayNumber % BACKUP_SLOTS).padStart(2, "0")}`;
  const path = await invoke<string>("backup_slot_path", { name: slot });
  await exec("VACUUM INTO $1", [path]);
  await setSetting("last_backup_day", today);
}

export async function backupToFile(): Promise<string | null> {
  const target = await save({
    defaultPath: `qalendar-backup-${toDay(new Date())}.db`,
    filters: [{ name: "Qalendar backup", extensions: ["db"] }],
  });
  if (!target) return null;
  await invoke("remove_file_if_exists", { path: target });
  await exec("VACUUM INTO $1", [target]);
  return target;
}

/** Stages a backup and restarts; the Rust side swaps it in before the database opens. */
export async function restoreFromFile(): Promise<boolean> {
  const dataDir = await invoke<string>("data_folder");
  const picked = await open({
    multiple: false,
    directory: false,
    defaultPath: `${dataDir}\\backups`,
    filters: [{ name: "Qalendar backup", extensions: ["db"] }],
  });
  if (!picked || Array.isArray(picked)) return false;
  await invoke("stage_restore", { path: picked });
  await invoke("restart_app");
  return true;
}

export async function dataFolder(): Promise<string> {
  return invoke<string>("data_folder");
}

export async function exportJson(): Promise<string | null> {
  const target = await save({
    defaultPath: `qalendar-export-${toDay(new Date())}.json`,
    filters: [{ name: "JSON", extensions: ["json"] }],
  });
  if (!target) return null;
  const tables = [
    "settings", "relationship_types", "contacts", "tags", "contact_tags", "skills", "contact_skills",
    "interactions", "categories", "events", "event_contacts", "checklist_items", "checklist_completions", "smart_lists",
  ];
  const dump: Record<string, unknown[]> = {};
  for (const t of tables) dump[t] = await select<unknown>(`SELECT * FROM ${t}`);
  const json = JSON.stringify({ app: "Qalendar", exported_at: nowIso(), tables: dump }, null, 2);
  await writeTextFile(target, json);
  return target;
}

async function writeTextFile(path: string, text: string): Promise<void> {
  await invoke("write_text_file", { path, contents: text });
}

// ---------- autostart (FR-NOT-02) ----------

export async function autostartEnabled(): Promise<boolean> {
  try {
    return await isEnabled();
  } catch {
    return false;
  }
}

export async function setAutostart(on: boolean): Promise<void> {
  try {
    if (on) await enable();
    else await disable();
  } catch (e) {
    console.error("autostart", e);
  }
}

/** Start with Windows by default, once; after that the user's choice in Settings stands. */
export async function initAutostart(): Promise<void> {
  if ((await getSetting("autostart_initialized")) === "1") return;
  await setAutostart(true);
  await setSetting("autostart_initialized", "1");
}

// ---------- notifications ----------

let canNotify: boolean | null = null;

async function notify(title: string, body: string): Promise<void> {
  try {
    if (canNotify === null) {
      canNotify = await isPermissionGranted();
      if (!canNotify) canNotify = (await requestPermission()) === "granted";
    }
    if (canNotify) sendNotification({ title, body });
  } catch (e) {
    console.error("notify", e);
  }
}

async function firedOnce(key: string): Promise<boolean> {
  const rows = await select<{ key: string }>("SELECT key FROM fired_reminders WHERE key = $1", [key]);
  if (rows.length) return false;
  await exec("INSERT OR IGNORE INTO fired_reminders (key, fired_at) VALUES ($1, $2)", [key, nowIso()]);
  return true;
}

function hhmmToday(hhmm: string): Date {
  const [h, m] = hhmm.split(":").map(Number);
  const d = new Date();
  d.setHours(h || 0, m || 0, 0, 0);
  return d;
}

// ---------- background loop ----------

const TICK_MS = 30_000;
let running = false;

export function startScheduler(): void {
  if (running) return;
  running = true;
  void tick();
  setInterval(() => void tick(), TICK_MS);
}

/** Missed reminders from the last 24 h are still shown once, marked as missed (FR-NOT-03). */
async function tick(): Promise<void> {
  try {
    const now = new Date();
    const settings = await getAllSettings();
    const lastTickIso = settings["last_tick"];
    const lastTick = lastTickIso ? new Date(lastTickIso) : new Date(now.getTime() - TICK_MS);
    const since = new Date(Math.max(lastTick.getTime(), now.getTime() - 86_400_000));

    await eventReminders(since, now);
    await autoInteractions(lastTick, now);
    await dailyDigest(settings, now);
    await checklistReminder(settings, now);
    await setSetting("last_tick", now.toISOString());
    // Prune old reminder keys.
    await exec("DELETE FROM fired_reminders WHERE fired_at < $1", [new Date(now.getTime() - 14 * 86_400_000).toISOString()]);
  } catch (e) {
    console.error("scheduler", e);
  }
}

async function eventReminders(since: Date, now: Date): Promise<void> {
  const events = (await listEvents()).filter((e) => e.reminder_minutes !== null);
  if (!events.length) return;
  const maxLead = Math.max(...events.map((e) => e.reminder_minutes ?? 0));
  const from = toLocalDateTime(since);
  const to = toLocalDateTime(new Date(now.getTime() + (maxLead + 1) * 60_000 + 86_400_000));
  for (const o of occurrences(events, from, to)) {
    const startD = parseLocal(o.event.all_day ? `${o.start}T09:00` : o.start);
    const fireAt = new Date(startD.getTime() - (o.event.reminder_minutes ?? 0) * 60_000);
    if (fireAt > now || fireAt <= new Date(since.getTime() - 1)) continue;
    if (!(await firedOnce(`ev|${o.event.id}|${o.start}|${o.event.reminder_minutes}`))) continue;
    const late = now.getTime() - fireAt.getTime() > 5 * 60_000;
    const when = o.event.all_day ? "today" : `at ${o.start.slice(11, 16)}`;
    await notify(`${late ? "Missed: " : ""}${o.event.title}`, `${o.event.location ? o.event.location + " · " : ""}Starts ${when}`);
  }
}

/** When a linked event ends, log an interaction with each linked contact (FR-CAL-08). */
async function autoInteractions(since: Date, now: Date): Promise<void> {
  const events = (await listEvents()).filter((e) => e.contactIds.length && e.counts_as_contact);
  if (!events.length) return;
  const windowStart = new Date(Math.max(since.getTime(), now.getTime() - 7 * 86_400_000) - 86_400_000);
  let changed = false;
  for (const o of occurrences(events, toLocalDateTime(windowStart), toLocalDateTime(now))) {
    const end = o.event.all_day ? parseLocal(addDays(o.end, 1)) : parseLocal(o.end);
    if (end > now) continue;
    const day = o.start.slice(0, 10);
    for (const cid of o.event.contactIds) {
      await exec(
        `INSERT OR IGNORE INTO interactions (id, contact_id, occurred_on, channel, note, event_id, created_at, updated_at)
         VALUES ($1,$2,$3,'In person',$4,$5,$6,$6)`,
        [crypto.randomUUID(), cid, day, o.event.title, o.event.id, nowIso()],
      );
      changed = true;
    }
  }
  if (changed) bump();
}

async function dailyDigest(settings: Record<string, string>, now: Date): Promise<void> {
  const time = settings["digest_time"];
  if (!time) return;
  if (now < hhmmToday(time)) return;
  const today = toDay(now);
  if (!(await firedOnce(`digest|${today}`))) return;
  const dueSoon = Number(settings["due_soon_days"] ?? "3");
  const contacts = withKit(await listContacts(), today, dueSoon);
  const overdue = contacts.filter((c) => c.kit.status === "overdue");
  const followups = contacts.filter((c) => c.next_followup_date && c.next_followup_date <= today);
  if (!overdue.length && !followups.length) return;
  const names = overdue.slice(0, 3).map((c) => c.first_name).join(", ");
  const parts: string[] = [];
  if (overdue.length) parts.push(`${overdue.length} overdue${names ? ` (${names}${overdue.length > 3 ? ", ..." : ""})` : ""}`);
  if (followups.length) parts.push(`${followups.length} follow-up${followups.length > 1 ? "s" : ""} due`);
  await notify("Keep in touch", parts.join(" · "));
}

async function checklistReminder(settings: Record<string, string>, now: Date): Promise<void> {
  const time = settings["checklist_reminder_time"];
  if (!time) return;
  if (now < hhmmToday(time)) return;
  const today = logicalToday(now, Number(settings["day_start_hour"] ?? "4"));
  if (!(await firedOnce(`checklist|${today}`))) return;
  const items = itemsForDay(await listItems(), today);
  if (!items.length) return;
  const done = await listCompletions(today, today);
  const doneIds = new Set(done.filter((d) => d.score > 0).map((d) => d.item_id));
  const left = items.filter((i) => !doneIds.has(i.id));
  if (!left.length) return;
  await notify("Daily checklist", `${left.length} item${left.length > 1 ? "s" : ""} left today`);
}
