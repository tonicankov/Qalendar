import { bump, exec, nowIso, select, uuid } from "../db";
import { toDay } from "../domain/dates";
import { computeKit, KitResult } from "../domain/kit";

export interface RelationshipType {
  id: string;
  name: string;
  default_cadence_days: number | null;
  sort_order: number;
}

export interface ContactRow {
  id: string;
  first_name: string;
  last_name: string;
  nickname: string | null;
  email: string | null;
  phone: string | null;
  company: string | null;
  role: string | null;
  relationship_type_id: string | null;
  cadence_days: number | null;
  where_met: string | null;
  date_met: string | null;
  birthday: string | null;
  useful_for: string | null;
  notes: string | null;
  next_followup_date: string | null;
  next_followup_note: string | null;
  snoozed_until: string | null;
  introduced_by_id: string | null;
  archived_at: string | null;
  photo: string | null;
  created_at: string;
  updated_at: string;
}

export interface SkillRef {
  name: string;
  level: number | null;
  note: string | null;
}

export interface Contact extends ContactRow {
  tags: string[];
  usefulTags: string[];
  skills: SkillRef[];
  lastContacted: string | null;
  lastNote: string | null;
}

export interface ContactWithKit extends Contact {
  kit: KitResult;
}

export interface Interaction {
  id: string;
  contact_id: string;
  occurred_on: string;
  channel: string;
  note: string | null;
  event_id: string | null;
}

export function fullName(c: Pick<ContactRow, "first_name" | "last_name" | "nickname">): string {
  const n = `${c.first_name} ${c.last_name}`.trim();
  return c.nickname ? `${n} (${c.nickname})` : n;
}

export async function listRelationshipTypes(): Promise<RelationshipType[]> {
  return select<RelationshipType>("SELECT * FROM relationship_types ORDER BY sort_order, name");
}

export async function saveRelationshipType(rt: Partial<RelationshipType> & { name: string }): Promise<void> {
  const now = nowIso();
  if (rt.id) {
    await exec("UPDATE relationship_types SET name=$1, default_cadence_days=$2, updated_at=$3 WHERE id=$4", [
      rt.name, rt.default_cadence_days ?? null, now, rt.id,
    ]);
  } else {
    await exec(
      "INSERT INTO relationship_types (id, name, default_cadence_days, sort_order, created_at, updated_at) VALUES ($1,$2,$3,(SELECT COALESCE(MAX(sort_order),0)+1 FROM relationship_types),$4,$4)",
      [uuid(), rt.name, rt.default_cadence_days ?? null, now],
    );
  }
  bump();
}

export async function deleteRelationshipType(id: string): Promise<void> {
  await exec("DELETE FROM relationship_types WHERE id=$1", [id]);
  bump();
}

/** Loads every contact with tags, skills and last interaction in four queries. */
export async function listContacts(includeArchived = false): Promise<Contact[]> {
  const rows = await select<ContactRow>(
    `SELECT * FROM contacts ${includeArchived ? "" : "WHERE archived_at IS NULL"} ORDER BY first_name COLLATE NOCASE, last_name COLLATE NOCASE`,
  );
  const tagRows = await select<{ contact_id: string; name: string; kind: string }>(
    "SELECT ct.contact_id, t.name, t.kind FROM contact_tags ct JOIN tags t ON t.id = ct.tag_id ORDER BY t.name COLLATE NOCASE",
  );
  const skillRows = await select<{ contact_id: string; name: string; level: number | null; note: string | null }>(
    "SELECT cs.contact_id, s.name, cs.level, cs.note FROM contact_skills cs JOIN skills s ON s.id = cs.skill_id ORDER BY s.name COLLATE NOCASE",
  );
  const lastRows = await select<{ contact_id: string; last_on: string; note: string | null }>(
    `SELECT i.contact_id, i.occurred_on AS last_on, i.note FROM interactions i
     JOIN (SELECT contact_id, MAX(occurred_on) AS m FROM interactions GROUP BY contact_id) x
       ON x.contact_id = i.contact_id AND x.m = i.occurred_on`,
  );
  const tags = new Map<string, string[]>();
  const useful = new Map<string, string[]>();
  for (const t of tagRows) {
    const m = t.kind === "useful_for" ? useful : tags;
    if (!m.has(t.contact_id)) m.set(t.contact_id, []);
    m.get(t.contact_id)!.push(t.name);
  }
  const skills = new Map<string, SkillRef[]>();
  for (const s of skillRows) {
    if (!skills.has(s.contact_id)) skills.set(s.contact_id, []);
    skills.get(s.contact_id)!.push({ name: s.name, level: s.level, note: s.note });
  }
  const last = new Map<string, { on: string; note: string | null }>();
  for (const l of lastRows) last.set(l.contact_id, { on: l.last_on, note: l.note });
  return rows.map((r) => ({
    ...r,
    tags: tags.get(r.id) ?? [],
    usefulTags: useful.get(r.id) ?? [],
    skills: skills.get(r.id) ?? [],
    lastContacted: last.get(r.id)?.on ?? null,
    lastNote: last.get(r.id)?.note ?? null,
  }));
}

export function withKit(contacts: Contact[], today: string, dueSoonDays: number): ContactWithKit[] {
  return contacts.map((c) => ({
    ...c,
    kit: computeKit(
      {
        cadenceDays: c.cadence_days,
        lastContacted: c.lastContacted,
        createdOn: toDay(new Date(c.created_at)),
        snoozedUntil: c.snoozed_until,
      },
      today,
      dueSoonDays,
    ),
  }));
}

export async function getContact(id: string): Promise<Contact | null> {
  const all = await listContacts(true);
  return all.find((c) => c.id === id) ?? null;
}

export interface ContactInput extends Partial<ContactRow> {
  first_name: string;
  skills: SkillRef[];
  relationshipName?: string;
}

const FIELDS: (keyof ContactRow)[] = [
  "first_name", "last_name", "nickname", "email", "phone", "company", "role",
  "relationship_type_id", "cadence_days", "where_met", "date_met", "birthday",
  "useful_for", "notes", "next_followup_date", "next_followup_note", "snoozed_until",
  "introduced_by_id", "photo",
];

function clean(v: unknown): unknown {
  if (v === undefined) return null;
  if (typeof v === "string") {
    const t = v.trim();
    return t === "" ? null : t;
  }
  return v;
}

/** Finds a relationship type by name (case-insensitive) or creates it. Empty = none. */
export async function ensureRelationshipType(name: string | undefined): Promise<string | null> {
  const n = (name ?? "").trim();
  if (!n) return null;
  const rows = await select<{ id: string }>("SELECT id FROM relationship_types WHERE name = $1", [n]);
  if (rows[0]) return rows[0].id;
  const id = uuid();
  const now = nowIso();
  await exec(
    "INSERT INTO relationship_types (id, name, default_cadence_days, sort_order, created_at, updated_at) VALUES ($1,$2,NULL,(SELECT COALESCE(MAX(sort_order),0)+1 FROM relationship_types),$3,$3)",
    [id, n, now],
  );
  return id;
}

export async function saveContact(input: ContactInput): Promise<string> {
  if (input.relationshipName !== undefined) {
    input = { ...input, relationship_type_id: await ensureRelationshipType(input.relationshipName) };
  }
  const now = nowIso();
  const id = input.id ?? uuid();
  const values = FIELDS.map((f) => (f === "last_name" ? (clean(input[f]) ?? "") : clean(input[f])));
  if (input.id) {
    const sets = FIELDS.map((f, i) => `${f} = $${i + 1}`).join(", ");
    await exec(`UPDATE contacts SET ${sets}, updated_at = $${FIELDS.length + 1} WHERE id = $${FIELDS.length + 2}`, [
      ...values, now, id,
    ]);
  } else {
    const cols = [...FIELDS, "created_at", "updated_at", "id"];
    const ph = cols.map((_, i) => `$${i + 1}`).join(", ");
    await exec(`INSERT INTO contacts (${cols.join(", ")}) VALUES (${ph})`, [...values, now, now, id]);
  }
  await setSkills(id, input.skills);
  bump();
  return id;
}

async function setTags(contactId: string, names: string[], kind: string): Promise<void> {
  await exec(
    "DELETE FROM contact_tags WHERE contact_id = $1 AND tag_id IN (SELECT id FROM tags WHERE kind = $2)",
    [contactId, kind],
  );
  const now = nowIso();
  for (const raw of dedupe(names)) {
    await exec(
      "INSERT INTO tags (id, name, kind, created_at, updated_at) VALUES ($1,$2,$3,$4,$4) ON CONFLICT(name, kind) DO NOTHING",
      [uuid(), raw, kind, now],
    );
    await exec(
      "INSERT OR IGNORE INTO contact_tags (contact_id, tag_id) SELECT $1, id FROM tags WHERE name = $2 AND kind = $3",
      [contactId, raw, kind],
    );
  }
}

async function setSkills(contactId: string, skills: SkillRef[]): Promise<void> {
  await exec("DELETE FROM contact_skills WHERE contact_id = $1", [contactId]);
  const now = nowIso();
  const seen = new Set<string>();
  for (const s of skills) {
    const name = s.name.trim();
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    await exec(
      "INSERT INTO skills (id, name, created_at, updated_at) VALUES ($1,$2,$3,$3) ON CONFLICT(name) DO NOTHING",
      [uuid(), name, now],
    );
    await exec(
      "INSERT OR IGNORE INTO contact_skills (contact_id, skill_id, level, note) SELECT $1, id, $3, $4 FROM skills WHERE name = $2",
      [contactId, name, s.level ?? null, s.note ?? null],
    );
  }
}

function dedupe(names: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const n of names) {
    const t = n.trim();
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
  }
  return out;
}

export async function setArchived(id: string, archived: boolean): Promise<void> {
  await exec("UPDATE contacts SET archived_at = $1, updated_at = $2 WHERE id = $3", [
    archived ? nowIso() : null, nowIso(), id,
  ]);
  bump();
}

export async function deleteContact(id: string): Promise<void> {
  await exec("DELETE FROM contacts WHERE id = $1", [id]);
  await exec("DELETE FROM tags WHERE id NOT IN (SELECT tag_id FROM contact_tags)");
  await exec("DELETE FROM skills WHERE id NOT IN (SELECT skill_id FROM contact_skills)");
  bump();
}

export async function snooze(id: string, untilDay: string | null): Promise<void> {
  await exec("UPDATE contacts SET snoozed_until = $1, updated_at = $2 WHERE id = $3", [untilDay, nowIso(), id]);
  bump();
}

export async function setFollowup(id: string, day: string | null, note: string | null): Promise<void> {
  await exec("UPDATE contacts SET next_followup_date = $1, next_followup_note = $2, updated_at = $3 WHERE id = $4", [
    day, note, nowIso(), id,
  ]);
  bump();
}

// ---- interactions ----

export async function listInteractions(contactId: string): Promise<Interaction[]> {
  return select<Interaction>(
    "SELECT * FROM interactions WHERE contact_id = $1 ORDER BY occurred_on DESC, created_at DESC",
    [contactId],
  );
}

export async function logInteraction(
  contactId: string,
  occurredOn: string,
  channel: string,
  note: string | null,
  eventId: string | null = null,
): Promise<void> {
  const now = nowIso();
  await exec(
    `INSERT INTO interactions (id, contact_id, occurred_on, channel, note, event_id, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$7)`,
    [uuid(), contactId, occurredOn, channel, note?.trim() || null, eventId, now],
  );
  // Logging contact ends any snooze.
  await exec("UPDATE contacts SET snoozed_until = NULL WHERE id = $1", [contactId]);
  bump();
}

export async function deleteInteraction(id: string): Promise<void> {
  await exec("DELETE FROM interactions WHERE id = $1", [id]);
  bump();
}

export async function allTagNames(kind: string): Promise<string[]> {
  const rows = await select<{ name: string }>("SELECT name FROM tags WHERE kind = $1 ORDER BY name COLLATE NOCASE", [kind]);
  return rows.map((r) => r.name);
}

export async function allSkillNames(): Promise<string[]> {
  const rows = await select<{ name: string }>("SELECT name FROM skills ORDER BY name COLLATE NOCASE");
  return rows.map((r) => r.name);
}

// ---- smart lists ----

export interface PeopleFilter {
  text: string;
  tag: string;
  skill: string;
  relationship: string;
  status: string; // "" | overdue | due_soon | ok | snoozed | none
  company: string;
}

export const EMPTY_FILTER: PeopleFilter = { text: "", tag: "", skill: "", relationship: "", status: "", company: "" };

export interface SmartList {
  id: string;
  name: string;
  filter: PeopleFilter;
}

export async function listSmartLists(): Promise<SmartList[]> {
  const rows = await select<{ id: string; name: string; filter_json: string }>(
    "SELECT id, name, filter_json FROM smart_lists ORDER BY name COLLATE NOCASE",
  );
  return rows.map((r) => ({ id: r.id, name: r.name, filter: { ...EMPTY_FILTER, ...JSON.parse(r.filter_json) } }));
}

export async function saveSmartList(name: string, filter: PeopleFilter): Promise<void> {
  const now = nowIso();
  await exec("INSERT INTO smart_lists (id, name, filter_json, created_at, updated_at) VALUES ($1,$2,$3,$4,$4)", [
    uuid(), name, JSON.stringify(filter), now,
  ]);
  bump();
}

export async function deleteSmartList(id: string): Promise<void> {
  await exec("DELETE FROM smart_lists WHERE id = $1", [id]);
  bump();
}

export function matchesFilter(c: ContactWithKit, f: PeopleFilter): boolean {
  if (f.tag && !c.tags.concat(c.usefulTags).some((t) => t.toLowerCase() === f.tag.toLowerCase())) return false;
  if (f.skill && !c.skills.some((s) => s.name.toLowerCase() === f.skill.toLowerCase())) return false;
  if (f.relationship && c.relationship_type_id !== f.relationship) return false;
  if (f.status && c.kit.status !== f.status) return false;
  if (f.company && !(c.company ?? "").toLowerCase().includes(f.company.toLowerCase())) return false;
  if (f.text) {
    const hay = [
      c.first_name, c.last_name, c.nickname, c.company, c.role, c.useful_for, c.notes, c.where_met, c.email,
      ...c.tags, ...c.usefulTags, ...c.skills.map((s) => s.name),
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    const words = f.text.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.every((w) => hay.includes(w))) return false;
  }
  return true;
}
