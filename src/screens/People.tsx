import { useEffect, useMemo, useState } from "react";
import { useDataVersion } from "../db";
import { formatDay, formatShort } from "../domain/dates";
import { cadenceLabel, CADENCE_OPTIONS, CHANNELS, relativeDays } from "../domain/kit";
import {
  allSkillNames,
  allTagNames,
  Contact,
  ContactInput,
  ContactWithKit,
  deleteContact,
  deleteInteraction,
  deleteSmartList,
  EMPTY_FILTER,
  fullName,
  Interaction,
  listContacts,
  listInteractions,
  listRelationshipTypes,
  listSmartLists,
  logInteraction,
  matchesFilter,
  PeopleFilter,
  RelationshipType,
  saveContact,
  saveSmartList,
  setArchived,
  setFollowup,
  SkillRef,
  SmartList,
  snooze,
  withKit,
} from "../repo/contacts";
import { EventFull, listEvents } from "../repo/events";
import { confirmAction, Empty, Field, Modal, StatusBadge, TagInput } from "../components/ui";
import { addDays } from "../domain/dates";

export function usePeople(today: string, dueSoonDays: number) {
  const version = useDataVersion();
  const [contacts, setContacts] = useState<ContactWithKit[]>([]);
  const [types, setTypes] = useState<RelationshipType[]>([]);
  useEffect(() => {
    void Promise.all([listContacts(), listRelationshipTypes()]).then(([c, t]) => {
      setContacts(withKit(c, today, dueSoonDays));
      setTypes(t);
    });
  }, [version, today, dueSoonDays]);
  return { contacts, types };
}

export function PeopleScreen(props: { today: string; dueSoonDays: number; openId: string | null; onOpened: () => void }) {
  const { contacts, types } = usePeople(props.today, props.dueSoonDays);
  const version = useDataVersion();
  const [filter, setFilter] = useState<PeopleFilter>(EMPTY_FILTER);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<Contact | "new" | null>(null);
  const [smart, setSmart] = useState<SmartList[]>([]);
  const [tagNames, setTagNames] = useState<string[]>([]);
  const [skillNames, setSkillNames] = useState<string[]>([]);

  useEffect(() => {
    void listSmartLists().then(setSmart);
    void Promise.all([allTagNames("general"), allTagNames("useful_for"), allSkillNames()]).then(([g, u, s]) => {
      setTagNames([...new Set([...g, ...u])]);
      setSkillNames(s);
    });
  }, [version]);

  useEffect(() => {
    if (props.openId) {
      setSelected(props.openId);
      props.onOpened();
    }
  }, [props.openId]);

  const filtered = useMemo(() => contacts.filter((c) => matchesFilter(c, filter)), [contacts, filter]);
  const current = contacts.find((c) => c.id === selected) ?? null;
  const typeName = (id: string | null) => types.find((t) => t.id === id)?.name ?? "";
  const filterActive = JSON.stringify(filter) !== JSON.stringify(EMPTY_FILTER);

  return (
    <div className="screen">
      <div className="screen-head">
        <h1>People</h1>
        <div className="head-actions">
          <button className="btn btn-primary" onClick={() => setEditing("new")}>
            Add person
          </button>
        </div>
      </div>

      <div className="filters">
        <input
          className="search"
          placeholder="Search name, company, skills, tags, useful for, notes..."
          value={filter.text}
          onChange={(e) => setFilter({ ...filter, text: e.target.value })}
        />
        <select value={filter.skill} onChange={(e) => setFilter({ ...filter, skill: e.target.value })}>
          <option value="">Any skill</option>
          {skillNames.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <select value={filter.tag} onChange={(e) => setFilter({ ...filter, tag: e.target.value })}>
          <option value="">Any tag</option>
          {tagNames.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <select value={filter.relationship} onChange={(e) => setFilter({ ...filter, relationship: e.target.value })}>
          <option value="">Any relationship</option>
          {types.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <select value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value })}>
          <option value="">Any status</option>
          <option value="overdue">Overdue</option>
          <option value="due_soon">Due soon</option>
          <option value="ok">On track</option>
          <option value="snoozed">Snoozed</option>
          <option value="none">No cadence</option>
        </select>
        {filterActive && (
          <>
            <button
              className="btn"
              onClick={async () => {
                const name = window.prompt("Name this smart list", "");
                if (name?.trim()) await saveSmartList(name.trim(), filter);
              }}
            >
              Save as smart list
            </button>
            <button className="link-btn" onClick={() => setFilter(EMPTY_FILTER)}>
              Clear
            </button>
          </>
        )}
      </div>
      {smart.length > 0 && (
        <div className="smart-lists">
          <span className="muted small">Smart lists:</span>
          {smart.map((s) => (
            <span key={s.id} className="chip chip-btn">
              <button className="chip-label" onClick={() => setFilter(s.filter)}>
                {s.name}
              </button>
              <button
                className="chip-x"
                onClick={() => confirmAction(`Delete smart list "${s.name}"?`) && void deleteSmartList(s.id)}
                aria-label={`Delete ${s.name}`}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="split">
        <div className="list-pane">
          {contacts.length === 0 ? (
            <Empty title="No people yet" action={<button className="btn btn-primary" onClick={() => setEditing("new")}>Add your first person</button>}>
              Save who you know, what they're good at and what they can help with.
            </Empty>
          ) : filtered.length === 0 ? (
            <Empty title="No one matches these filters" />
          ) : (
            <>
              <div className="muted small list-count">
                {filtered.length} of {contacts.length}
              </div>
              {filtered.map((c) => (
                <button key={c.id} className={`person-row ${c.id === selected ? "sel" : ""}`} onClick={() => setSelected(c.id)}>
                  <div className="avatar">{initials(c)}</div>
                  <div className="person-main">
                    <div className="person-name">{fullName(c)}</div>
                    <div className="person-meta">
                      {[c.role, c.company].filter(Boolean).join(" at ") || typeName(c.relationship_type_id)}
                    </div>
                    <div className="person-chips">
                      {c.skills.slice(0, 3).map((s) => (
                        <span key={s.name} className="mini-chip skill">
                          {s.name}
                        </span>
                      ))}
                      {c.tags.slice(0, 2).map((t) => (
                        <span key={t} className="mini-chip">
                          {t}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="person-side">
                    <StatusBadge status={c.kit.status} daysOverdue={c.kit.daysOverdue} />
                    <div className="muted small">{relativeDays(c.kit.daysSinceContact)}</div>
                  </div>
                </button>
              ))}
            </>
          )}
        </div>
        <div className="detail-pane">
          {current ? (
            <ContactDetail
              contact={current}
              today={props.today}
              typeName={typeName(current.relationship_type_id)}
              introducer={contacts.find((x) => x.id === current.introduced_by_id) ?? null}
              onEdit={() => setEditing(current)}
              onDeleted={() => setSelected(null)}
              onOpen={setSelected}
            />
          ) : (
            <Empty title="Select a person">Their skills, history and next follow-up show here.</Empty>
          )}
        </div>
      </div>

      {editing && (
        <ContactEditor
          contact={editing === "new" ? null : editing}
          types={types}
          contacts={contacts}
          tagNames={tagNames}
          skillNames={skillNames}
          onClose={() => setEditing(null)}
          onSaved={(id) => setSelected(id)}
        />
      )}
    </div>
  );
}

export function initials(c: { first_name: string; last_name: string }) {
  return `${c.first_name[0] ?? ""}${c.last_name[0] ?? ""}`.toUpperCase();
}

function ContactDetail(props: {
  contact: ContactWithKit;
  today: string;
  typeName: string;
  introducer: Contact | null;
  onEdit: () => void;
  onDeleted: () => void;
  onOpen: (id: string) => void;
}) {
  const c = props.contact;
  const version = useDataVersion();
  const [history, setHistory] = useState<Interaction[]>([]);
  const [events, setEvents] = useState<EventFull[]>([]);
  const [logging, setLogging] = useState(false);
  const [followup, setFollowupOpen] = useState(false);
  useEffect(() => {
    void listInteractions(c.id).then(setHistory);
    void listEvents().then((e) => setEvents(e.filter((x) => x.contactIds.includes(c.id))));
  }, [c.id, version]);

  const upcoming = events.filter((e) => e.start_at.slice(0, 10) >= props.today || e.rrule).slice(0, 5);

  return (
    <div className="detail">
      <div className="detail-head">
        <div className="avatar avatar-lg">{initials(c)}</div>
        <div>
          <h2>{fullName(c)}</h2>
          <div className="muted">
            {[c.role, c.company].filter(Boolean).join(" at ")}
            {props.typeName && ` · ${props.typeName}`}
          </div>
        </div>
        <span className="spacer" />
        <button className="btn" onClick={props.onEdit}>
          Edit
        </button>
      </div>

      <div className="kit-box">
        <div>
          <div className="kit-big">{relativeDays(c.kit.daysSinceContact)}</div>
          <div className="muted small">
            last contacted{c.lastContacted ? ` · ${formatDay(c.lastContacted)}` : ""}
          </div>
        </div>
        <div>
          <StatusBadge status={c.kit.status} daysOverdue={c.kit.daysOverdue} />
          <div className="muted small">
            {cadenceLabel(c.cadence_days)}
            {c.kit.dueDate && ` · due ${formatShort(c.kit.dueDate)}`}
          </div>
        </div>
        <div className="kit-actions">
          <button className="btn btn-primary" onClick={() => void logInteraction(c.id, props.today, "Message", null)}>
            Contacted today
          </button>
          <button className="btn" onClick={() => setLogging(true)}>
            Log...
          </button>
          {c.cadence_days ? (
            <button className="btn" onClick={() => void snooze(c.id, addDays(props.today, 7))}>
              Snooze 7d
            </button>
          ) : null}
        </div>
      </div>

      <div className="followup">
        {c.next_followup_date ? (
          <>
            <b>Follow up {formatShort(c.next_followup_date)}:</b> {c.next_followup_note ?? ""}{" "}
            <button className="link-btn" onClick={() => void setFollowup(c.id, null, null)}>
              Done
            </button>
          </>
        ) : (
          <button className="link-btn" onClick={() => setFollowupOpen(true)}>
            + Set a follow-up
          </button>
        )}
      </div>

      <dl className="facts">
        {c.useful_for || c.usefulTags.length ? (
          <>
            <dt>Useful for</dt>
            <dd>
              {c.useful_for}
              <div className="person-chips">
                {c.usefulTags.map((t) => (
                  <span key={t} className="mini-chip useful">
                    {t}
                  </span>
                ))}
              </div>
            </dd>
          </>
        ) : null}
        {c.skills.length > 0 && (
          <>
            <dt>Skills</dt>
            <dd className="person-chips">
              {c.skills.map((s) => (
                <span key={s.name} className="mini-chip skill" title={s.note ?? ""}>
                  {s.name}
                  {s.level ? ` ${"●".repeat(s.level)}${"○".repeat(5 - s.level)}` : ""}
                </span>
              ))}
            </dd>
          </>
        )}
        {c.tags.length > 0 && (
          <>
            <dt>Tags</dt>
            <dd className="person-chips">
              {c.tags.map((t) => (
                <span key={t} className="mini-chip">
                  {t}
                </span>
              ))}
            </dd>
          </>
        )}
        {c.email && (<><dt>Email</dt><dd>{c.email}</dd></>)}
        {c.phone && (<><dt>Phone</dt><dd>{c.phone}</dd></>)}
        {c.birthday && (<><dt>Birthday</dt><dd>{formatDay(c.birthday)}</dd></>)}
        {(c.where_met || c.date_met) && (
          <>
            <dt>Met</dt>
            <dd>{[c.where_met, c.date_met && formatDay(c.date_met)].filter(Boolean).join(", ")}</dd>
          </>
        )}
        {props.introducer && (
          <>
            <dt>Introduced by</dt>
            <dd>
              <button className="link-btn" onClick={() => props.onOpen(props.introducer!.id)}>
                {fullName(props.introducer)}
              </button>
            </dd>
          </>
        )}
        {c.notes && (<><dt>Notes</dt><dd className="pre">{c.notes}</dd></>)}
      </dl>

      {upcoming.length > 0 && (
        <>
          <h3>Events together</h3>
          <ul className="plain">
            {upcoming.map((e) => (
              <li key={e.id}>
                {e.title} · {formatDay(e.start_at.slice(0, 10))}
                {e.rrule ? " (repeats)" : ""}
              </li>
            ))}
          </ul>
        </>
      )}

      <h3>History</h3>
      {history.length === 0 ? (
        <p className="muted">No interactions logged yet.</p>
      ) : (
        <ul className="timeline">
          {history.map((h) => (
            <li key={h.id}>
              <span className="tl-date">{formatShort(h.occurred_on)} {h.occurred_on.slice(0, 4)}</span>
              <span className="tl-channel">{h.channel}</span>
              <span className="tl-note">{h.note}</span>
              <button className="link-btn" onClick={() => confirmAction("Delete this interaction?") && void deleteInteraction(h.id)}>
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="detail-foot">
        <button className="link-btn" onClick={() => void setArchived(c.id, true)}>
          Archive
        </button>
        <button
          className="link-btn danger"
          onClick={async () => {
            if (confirmAction(`Delete ${fullName(c)} and their history? This cannot be undone.`)) {
              await deleteContact(c.id);
              props.onDeleted();
            }
          }}
        >
          Delete
        </button>
      </div>

      {logging && <LogInteractionModal contactId={c.id} name={fullName(c)} today={props.today} onClose={() => setLogging(false)} />}
      {followup && <FollowupModal contactId={c.id} today={props.today} onClose={() => setFollowupOpen(false)} />}
    </div>
  );
}

export function LogInteractionModal(props: { contactId: string; name: string; today: string; onClose: () => void }) {
  const [day, setDay] = useState(props.today);
  const [channel, setChannel] = useState<string>("In person");
  const [note, setNote] = useState("");
  return (
    <Modal
      title={`Log contact with ${props.name}`}
      onClose={props.onClose}
      footer={
        <>
          <span className="spacer" />
          <button className="btn" onClick={props.onClose}>Cancel</button>
          <button
            className="btn btn-primary"
            onClick={async () => {
              await logInteraction(props.contactId, day, channel, note);
              props.onClose();
            }}
          >
            Save
          </button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Date">
          <input type="date" value={day} max={props.today} onChange={(e) => setDay(e.target.value)} />
        </Field>
        <Field label="How">
          <select value={channel} onChange={(e) => setChannel(e.target.value)}>
            {CHANNELS.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>
        <Field label="Note" full>
          <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What did you talk about?" autoFocus />
        </Field>
      </div>
    </Modal>
  );
}

function FollowupModal(props: { contactId: string; today: string; onClose: () => void }) {
  const [day, setDay] = useState(addDays(props.today, 7));
  const [note, setNote] = useState("");
  return (
    <Modal
      title="Set a follow-up"
      onClose={props.onClose}
      footer={
        <>
          <span className="spacer" />
          <button className="btn" onClick={props.onClose}>Cancel</button>
          <button
            className="btn btn-primary"
            onClick={async () => {
              await setFollowup(props.contactId, day, note.trim() || null);
              props.onClose();
            }}
          >
            Save
          </button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Date">
          <input type="date" value={day} onChange={(e) => setDay(e.target.value)} />
        </Field>
        <Field label="What to follow up on" full>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. ask about the new job" autoFocus />
        </Field>
      </div>
    </Modal>
  );
}

function ContactEditor(props: {
  contact: Contact | null;
  types: RelationshipType[];
  contacts: Contact[];
  tagNames: string[];
  skillNames: string[];
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const c = props.contact;
  const [f, setF] = useState<ContactInput>(() => ({
    ...(c ?? {}),
    first_name: c?.first_name ?? "",
    tags: c?.tags ?? [],
    usefulTags: c?.usefulTags ?? [],
    skills: c?.skills ?? [],
    relationship_type_id: c?.relationship_type_id ?? props.types[0]?.id ?? null,
    cadence_days: c ? c.cadence_days : (props.types[0]?.default_cadence_days ?? null),
  }));
  const set = (patch: Partial<ContactInput>) => setF((old) => ({ ...old, ...patch }));
  const text = (k: keyof ContactInput) => ({
    value: (f[k] as string | null | undefined) ?? "",
    onChange: (e: { target: { value: string } }) => set({ [k]: e.target.value } as Partial<ContactInput>),
  });
  const [newSkill, setNewSkill] = useState("");
  const cadenceIsCustom = f.cadence_days != null && !CADENCE_OPTIONS.some((o) => o.days === f.cadence_days);

  const save = async () => {
    if (!f.first_name?.trim()) return;
    const id = await saveContact(f);
    props.onSaved(id);
    props.onClose();
  };

  const addSkill = (name: string) => {
    const n = name.trim();
    if (!n || f.skills.some((s) => s.name.toLowerCase() === n.toLowerCase())) return;
    set({ skills: [...f.skills, { name: n, level: null, note: null }] });
    setNewSkill("");
  };
  const updateSkill = (i: number, patch: Partial<SkillRef>) =>
    set({ skills: f.skills.map((s, j) => (j === i ? { ...s, ...patch } : s)) });

  return (
    <Modal
      title={c ? `Edit ${fullName(c)}` : "Add person"}
      onClose={props.onClose}
      wide
      footer={
        <>
          <span className="spacer" />
          <button className="btn" onClick={props.onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={() => void save()} disabled={!f.first_name?.trim()}>
            Save
          </button>
        </>
      }
    >
      <div className="form-grid three">
        <Field label="First name">
          <input autoFocus {...text("first_name")} />
        </Field>
        <Field label="Last name">
          <input {...text("last_name")} />
        </Field>
        <Field label="Nickname">
          <input {...text("nickname")} />
        </Field>
        <Field label="Company">
          <input {...text("company")} />
        </Field>
        <Field label="Role">
          <input {...text("role")} />
        </Field>
        <Field label="Relationship">
          <select
            value={f.relationship_type_id ?? ""}
            onChange={(e) => {
              const t = props.types.find((x) => x.id === e.target.value);
              set({ relationship_type_id: e.target.value || null, ...(c ? {} : { cadence_days: t?.default_cadence_days ?? null }) });
            }}
          >
            <option value="">None</option>
            {props.types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Keep in touch">
          <select
            value={cadenceIsCustom ? "custom" : String(f.cadence_days ?? "")}
            onChange={(e) => {
              const v = e.target.value;
              set({ cadence_days: v === "" ? null : v === "custom" ? 45 : Number(v) });
            }}
          >
            {CADENCE_OPTIONS.map((o) => (
              <option key={o.label} value={o.days ?? ""}>
                {o.label}
              </option>
            ))}
            <option value="custom">Custom...</option>
          </select>
        </Field>
        {cadenceIsCustom && (
          <Field label="Every N days">
            <input type="number" min={1} value={f.cadence_days ?? 30} onChange={(e) => set({ cadence_days: Math.max(1, Number(e.target.value) || 1) })} />
          </Field>
        )}
        <Field label="Email">
          <input type="email" {...text("email")} />
        </Field>
        <Field label="Phone">
          <input {...text("phone")} />
        </Field>
        <Field label="Birthday">
          <input type="date" {...text("birthday")} />
        </Field>
        <Field label="Where you met">
          <input {...text("where_met")} />
        </Field>
        <Field label="Date met">
          <input type="date" {...text("date_met")} />
        </Field>
        <Field label="Introduced by">
          <select value={f.introduced_by_id ?? ""} onChange={(e) => set({ introduced_by_id: e.target.value || null })}>
            <option value="">-</option>
            {props.contacts
              .filter((x) => x.id !== c?.id)
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {fullName(x)}
                </option>
              ))}
          </select>
        </Field>

        <Field label="Skills" full hint="Add a skill, then set a level 1-5 if you know it">
          <div className="skills-edit">
            {f.skills.map((s, i) => (
              <div key={s.name} className="skill-row">
                <span className="mini-chip skill">{s.name}</span>
                <select value={s.level ?? ""} onChange={(e) => updateSkill(i, { level: e.target.value ? Number(e.target.value) : null })}>
                  <option value="">Level -</option>
                  {[1, 2, 3, 4, 5].map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
                <input placeholder="note" value={s.note ?? ""} onChange={(e) => updateSkill(i, { note: e.target.value || null })} />
                <button type="button" className="link-btn" onClick={() => set({ skills: f.skills.filter((_, j) => j !== i) })}>
                  Remove
                </button>
              </div>
            ))}
            <div className="skill-row">
              <input
                list="skill-names"
                placeholder="e.g. Rust, UX design, fundraising"
                value={newSkill}
                onChange={(e) => setNewSkill(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addSkill(newSkill);
                  }
                }}
              />
              <datalist id="skill-names">
                {props.skillNames.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
              <button type="button" className="btn" onClick={() => addSkill(newSkill)}>
                Add skill
              </button>
            </div>
          </div>
        </Field>
        <Field label="Useful for" full hint="What can this person help with?">
          <textarea rows={2} {...text("useful_for")} placeholder="e.g. intro to ASML hiring managers, Rust code reviews" />
        </Field>
        <Field label="Useful-for keywords" full>
          <TagInput value={f.usefulTags} onChange={(v) => set({ usefulTags: v })} suggestions={props.tagNames} placeholder="e.g. referrals, investors" />
        </Field>
        <Field label="Tags" full>
          <TagInput value={f.tags} onChange={(v) => set({ tags: v })} suggestions={props.tagNames} placeholder="e.g. TU/e, Eindhoven, startup" />
        </Field>
        <Field label="Notes" full>
          <textarea rows={3} {...text("notes")} />
        </Field>
      </div>
    </Modal>
  );
}
