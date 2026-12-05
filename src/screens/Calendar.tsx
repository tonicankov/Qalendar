import { useEffect, useMemo, useRef, useState } from "react";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import listPlugin from "@fullcalendar/list";
import interactionPlugin from "@fullcalendar/interaction";
import type { EventInput as FcEventInput } from "@fullcalendar/core";
import { useDataVersion } from "../db";
import { addDays, parseDay, toDay, toLocalDateTime, WEEKDAYS } from "../domain/dates";
import { buildRrule, describeRepeat, parseRrule, RepeatSpec } from "../domain/recurrence";
import { Contact, fullName, listContacts } from "../repo/contacts";
import {
  Category,
  deleteEvent,
  addExdate,
  EventFull,
  EventInput,
  listCategories,
  listEvents,
  occurrences,
  saveEvent,
  saveSeriesEdit,
  SeriesScope,
} from "../repo/events";
import { confirmAction, Field, Modal } from "../components/ui";

export interface EditTarget {
  event: EventFull | null; // null = new
  occurrenceStart: string | null; // set when editing one occurrence of a series
  draft: Partial<EventInput>;
}

export function CalendarScreen(props: { today: string; onOpenPerson: (id: string) => void }) {
  const version = useDataVersion();
  const calRef = useRef<FullCalendar>(null);
  const [events, setEvents] = useState<EventFull[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [showBirthdays, setShowBirthdays] = useState(true);
  const [edit, setEdit] = useState<EditTarget | null>(null);

  useEffect(() => {
    void Promise.all([listEvents(), listCategories(), listContacts()]).then(([e, c, p]) => {
      setEvents(e);
      setCategories(c);
      setContacts(p);
    });
  }, [version]);

  useEffect(() => {
    calRef.current?.getApi().refetchEvents();
  }, [events, hidden, showBirthdays, categories]);

  const catColor = useMemo(() => new Map(categories.map((c) => [c.id, c.color])), [categories]);

  const fetchEvents = (info: { start: Date; end: Date }, success: (e: FcEventInput[]) => void) => {
    const from = toLocalDateTime(info.start);
    const to = toLocalDateTime(info.end);
    const visible = events.filter((e) => !hidden.has(e.category_id ?? "none"));
    const out: FcEventInput[] = occurrences(visible, from, to).map((o) => ({
      id: `${o.event.id}|${o.start}`,
      title: o.event.title,
      start: o.start,
      end: o.event.all_day ? addDays(o.end, 1) : o.end,
      allDay: !!o.event.all_day,
      backgroundColor: catColor.get(o.event.category_id ?? "") ?? "#7a7f8a",
      borderColor: catColor.get(o.event.category_id ?? "") ?? "#7a7f8a",
      extendedProps: { kind: "event", eventId: o.event.id, occStart: o.start, recurring: !!o.event.rrule },
    }));
    if (showBirthdays) {
      const fromDay = toDay(info.start);
      const toDayStr = toDay(info.end);
      for (const c of contacts) {
        if (!c.birthday) continue;
        for (let y = info.start.getFullYear(); y <= info.end.getFullYear(); y++) {
          const d = `${y}${c.birthday.slice(4, 10)}`;
          if (d >= fromDay && d < toDayStr) {
            out.push({
              id: `bday|${c.id}|${y}`,
              title: `Birthday: ${fullName(c)}`,
              start: d,
              allDay: true,
              editable: false,
              backgroundColor: "#c2557a",
              borderColor: "#c2557a",
              extendedProps: { kind: "birthday", contactId: c.id },
            });
          }
        }
      }
    }
    success(out);
  };

  const onDrop = async (info: any) => {
    const p = info.event.extendedProps;
    if (p.kind !== "event") return info.revert();
    const ev = events.find((e) => e.id === p.eventId);
    if (!ev) return info.revert();
    const allDay: boolean = info.event.allDay;
    const start: Date = info.event.start;
    const endRaw: Date | null = info.event.end;
    const startStr = allDay ? toDay(start) : toLocalDateTime(start);
    let endStr: string;
    if (allDay) endStr = endRaw ? addDays(toDay(endRaw), -1) : startStr;
    else endStr = toLocalDateTime(endRaw ?? new Date(start.getTime() + 3_600_000));
    const input = toInput(ev, { start_at: startStr, end_at: endStr, all_day: allDay });
    if (ev.rrule) {
      // Dragging one occurrence of a series moves only that occurrence.
      await saveSeriesEdit(ev, p.occStart, input, "one");
    } else {
      await saveEvent(input);
    }
  };

  return (
    <div className="screen screen-calendar">
      <div className="screen-head">
        <h1>Calendar</h1>
        <div className="head-actions">
          {categories.map((c) => (
            <label key={c.id} className="cat-toggle">
              <input
                type="checkbox"
                checked={!hidden.has(c.id)}
                onChange={() => {
                  const n = new Set(hidden);
                  n.has(c.id) ? n.delete(c.id) : n.add(c.id);
                  setHidden(n);
                }}
              />
              <span className="dot" style={{ background: c.color }} />
              {c.name}
            </label>
          ))}
          <label className="cat-toggle">
            <input type="checkbox" checked={showBirthdays} onChange={() => setShowBirthdays(!showBirthdays)} />
            <span className="dot" style={{ background: "#c2557a" }} />
            Birthdays
          </label>
          <button
            className="btn btn-primary"
            onClick={() => setEdit({ event: null, occurrenceStart: null, draft: defaultDraft(props.today, categories) })}
          >
            New event
          </button>
        </div>
      </div>
      <div className="calendar-wrap">
        <FullCalendar
          ref={calRef}
          plugins={[dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin]}
          initialView="timeGridWeek"
          headerToolbar={{ left: "prev,next today", center: "title", right: "timeGridDay,timeGridWeek,dayGridMonth,listWeek" }}
          buttonText={{ today: "Today", day: "Day", week: "Week", month: "Month", list: "Agenda" }}
          firstDay={1}
          nowIndicator
          selectable
          selectMirror
          editable
          dayMaxEvents
          height="100%"
          scrollTime="07:00:00"
          slotLabelFormat={{ hour: "2-digit", minute: "2-digit", hour12: false }}
          eventTimeFormat={{ hour: "2-digit", minute: "2-digit", hour12: false }}
          events={fetchEvents as any}
          select={(info) => {
            const start = info.allDay ? toDay(info.start) : toLocalDateTime(info.start);
            const end = info.allDay ? addDays(toDay(info.end), -1) : toLocalDateTime(info.end);
            setEdit({
              event: null,
              occurrenceStart: null,
              draft: { ...defaultDraft(props.today, categories), start_at: start, end_at: end, all_day: info.allDay },
            });
            info.view.calendar.unselect();
          }}
          eventClick={(info) => {
            const p = info.event.extendedProps;
            if (p.kind === "birthday") return props.onOpenPerson(p.contactId);
            const ev = events.find((e) => e.id === p.eventId);
            if (!ev) return;
            const occ: string = p.occStart;
            const draft = ev.rrule ? shiftToOccurrence(ev, occ) : {};
            setEdit({ event: ev, occurrenceStart: ev.rrule ? occ : null, draft });
          }}
          eventDrop={(info) => void onDrop(info)}
          eventResize={(info) => void onDrop(info)}
        />
      </div>
      {edit && (
        <EventEditor target={edit} categories={categories} contacts={contacts} onClose={() => setEdit(null)} />
      )}
    </div>
  );
}

export function defaultDraft(today: string, categories: Category[]): Partial<EventInput> {
  const now = new Date();
  const hour = Math.min(22, now.getHours() + 1);
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    start_at: `${today}T${pad(hour)}:00`,
    end_at: `${today}T${pad(hour + 1)}:00`,
    all_day: false,
    category_id: categories[0]?.id ?? null,
  };
}

function toInput(ev: EventFull, patch: Partial<EventInput> = {}): EventInput {
  return {
    id: ev.id,
    title: ev.title,
    start_at: ev.start_at,
    end_at: ev.end_at,
    all_day: !!ev.all_day,
    location: ev.location ?? "",
    notes: ev.notes ?? "",
    category_id: ev.category_id,
    rrule: ev.rrule,
    exdates: ev.exdates,
    reminder_minutes: ev.reminder_minutes,
    counts_as_contact: !!ev.counts_as_contact,
    contactIds: ev.contactIds,
    ...patch,
  };
}

/** Start/end of the clicked occurrence, keeping the series' times and duration. */
function shiftToOccurrence(ev: EventFull, occStart: string): Partial<EventInput> {
  const occDay = occStart.slice(0, 10);
  const days = Math.round((parseDay(occDay).getTime() - parseDay(ev.start_at.slice(0, 10)).getTime()) / 86_400_000);
  const endDay = addDays(ev.end_at.slice(0, 10), days);
  return {
    start_at: occDay + ev.start_at.slice(10),
    end_at: endDay + ev.end_at.slice(10),
  };
}

const REMINDERS: { label: string; value: number | null }[] = [
  { label: "No reminder", value: null },
  { label: "At start", value: 0 },
  { label: "5 min before", value: 5 },
  { label: "10 min before", value: 10 },
  { label: "15 min before", value: 15 },
  { label: "30 min before", value: 30 },
  { label: "1 hour before", value: 60 },
  { label: "2 hours before", value: 120 },
  { label: "1 day before", value: 1440 },
];

export function EventEditor(props: { target: EditTarget; categories: Category[]; contacts: Contact[]; onClose: () => void }) {
  const ev = props.target.event;
  const base: EventInput = ev
    ? toInput(ev, props.target.draft)
    : {
        title: "",
        start_at: "",
        end_at: "",
        all_day: false,
        location: "",
        notes: "",
        category_id: null,
        rrule: null,
        reminder_minutes: 15,
        counts_as_contact: true,
        contactIds: [],
        ...props.target.draft,
      } as EventInput;
  const [f, setF] = useState<EventInput>(base);
  const [repeat, setRepeat] = useState<RepeatSpec>(parseRrule(base.rrule, base.start_at.slice(0, 10)));
  const [askScope, setAskScope] = useState(false);
  const set = (patch: Partial<EventInput>) => setF((o) => ({ ...o, ...patch }));

  const startDay = f.start_at.slice(0, 10);
  const startTime = f.all_day ? "" : f.start_at.slice(11, 16) || "09:00";
  const endDay = f.end_at.slice(0, 10) || startDay;
  const endTime = f.all_day ? "" : f.end_at.slice(11, 16) || "10:00";

  const setStart = (day: string, time: string) => {
    // Keep the duration when the start moves.
    const oldStart = new Date(`${startDay}T${startTime || "00:00"}`);
    const oldEnd = new Date(`${endDay}T${endTime || "00:00"}`);
    const dur = Math.max(0, oldEnd.getTime() - oldStart.getTime());
    const ns = new Date(`${day}T${time || "00:00"}`);
    const ne = new Date(ns.getTime() + dur);
    set({
      start_at: f.all_day ? day : `${day}T${time}`,
      end_at: f.all_day ? toDay(ne) : toLocalDateTime(ne),
    });
  };

  const valid = f.title.trim() && startDay && (f.all_day ? endDay >= startDay : `${endDay}T${endTime}` >= `${startDay}T${startTime}`);

  const finalInput = (): EventInput => ({
    ...f,
    start_at: f.all_day ? startDay : `${startDay}T${startTime}`,
    end_at: f.all_day ? endDay : `${endDay}T${endTime}`,
    rrule: buildRrule(repeat),
  });

  const save = async (scope?: SeriesScope) => {
    if (!valid) return;
    const input = finalInput();
    if (ev && ev.rrule && props.target.occurrenceStart) {
      if (!scope) return setAskScope(true);
      await saveSeriesEdit(ev, props.target.occurrenceStart, input, scope);
    } else {
      await saveEvent(input);
    }
    props.onClose();
  };

  const remove = async () => {
    if (!ev) return;
    if (ev.rrule && props.target.occurrenceStart) {
      const all = confirmAction("Delete the whole series? Choose Cancel to delete only this occurrence.");
      if (all) await deleteEvent(ev.id);
      else await addExdate(ev, props.target.occurrenceStart);
    } else if (confirmAction(`Delete "${ev.title}"?`)) {
      await deleteEvent(ev.id);
    } else return;
    props.onClose();
  };

  const linked = props.contacts.filter((c) => f.contactIds.includes(c.id));
  const available = props.contacts.filter((c) => !f.contactIds.includes(c.id));

  return (
    <Modal
      title={ev ? "Edit event" : "New event"}
      onClose={props.onClose}
      wide
      footer={
        askScope ? (
          <>
            <span className="muted">This is a repeating event. Apply changes to:</span>
            <span className="spacer" />
            <button className="btn" onClick={() => void save("one")}>This event</button>
            <button className="btn" onClick={() => void save("following")}>This and following</button>
            <button className="btn btn-primary" onClick={() => void save("all")}>All events</button>
          </>
        ) : (
          <>
            {ev && (
              <button className="btn btn-danger" onClick={() => void remove()}>
                Delete
              </button>
            )}
            <span className="spacer" />
            <button className="btn" onClick={props.onClose}>Cancel</button>
            <button className="btn btn-primary" disabled={!valid} onClick={() => void save()}>
              Save
            </button>
          </>
        )
      }
    >
      <div className="form-grid three">
        <Field label="Title" full>
          <input autoFocus value={f.title} onChange={(e) => set({ title: e.target.value })} onKeyDown={(e) => e.key === "Enter" && void save()} />
        </Field>
        <Field label="Start date">
          <input type="date" value={startDay} onChange={(e) => setStart(e.target.value, startTime)} />
        </Field>
        {!f.all_day && (
          <Field label="Start time">
            <input type="time" value={startTime} onChange={(e) => setStart(startDay, e.target.value)} />
          </Field>
        )}
        <Field label="All day">
          <input
            type="checkbox"
            checked={f.all_day}
            onChange={(e) =>
              set(
                e.target.checked
                  ? { all_day: true, start_at: startDay, end_at: endDay }
                  : { all_day: false, start_at: `${startDay}T09:00`, end_at: `${startDay}T10:00` },
              )
            }
          />
        </Field>
        <Field label="End date">
          <input type="date" value={endDay} min={startDay} onChange={(e) => set({ end_at: f.all_day ? e.target.value : `${e.target.value}T${endTime}` })} />
        </Field>
        {!f.all_day && (
          <Field label="End time">
            <input type="time" value={endTime} onChange={(e) => set({ end_at: `${endDay}T${e.target.value}` })} />
          </Field>
        )}
        <Field label="Category">
          <select value={f.category_id ?? ""} onChange={(e) => set({ category_id: e.target.value || null })}>
            <option value="">None</option>
            {props.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Reminder">
          <select
            value={f.reminder_minutes === null ? "" : String(f.reminder_minutes)}
            onChange={(e) => set({ reminder_minutes: e.target.value === "" ? null : Number(e.target.value) })}
          >
            {REMINDERS.map((r) => (
              <option key={r.label} value={r.value === null ? "" : String(r.value)}>
                {r.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Location">
          <input value={f.location} onChange={(e) => set({ location: e.target.value })} />
        </Field>

        <Field label="Repeat" full hint={repeat.freq !== "none" ? describeRepeat(buildRrule(repeat)) : undefined}>
          <div className="repeat">
            <select value={repeat.freq} onChange={(e) => setRepeat({ ...repeat, freq: e.target.value as RepeatSpec["freq"] })}>
              <option value="none">Does not repeat</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
            </select>
            {repeat.freq !== "none" && (
              <>
                <span>every</span>
                <input
                  type="number"
                  min={1}
                  className="num"
                  value={repeat.interval}
                  onChange={(e) => setRepeat({ ...repeat, interval: Math.max(1, Number(e.target.value) || 1) })}
                />
                <span>{({ daily: "day(s)", weekly: "week(s)", monthly: "month(s)", yearly: "year(s)" } as Record<string, string>)[repeat.freq]}</span>
              </>
            )}
            {repeat.freq === "weekly" && (
              <div className="weekday-pick">
                {WEEKDAYS.map((d, i) => (
                  <button
                    key={d}
                    type="button"
                    className={`wd ${repeat.weekdays.includes(i) ? "wd-on" : ""}`}
                    onClick={() =>
                      setRepeat({
                        ...repeat,
                        weekdays: repeat.weekdays.includes(i) ? repeat.weekdays.filter((x) => x !== i) : [...repeat.weekdays, i],
                      })
                    }
                  >
                    {d.slice(0, 2)}
                  </button>
                ))}
              </div>
            )}
            {repeat.freq !== "none" && (
              <>
                <select value={repeat.endKind} onChange={(e) => setRepeat({ ...repeat, endKind: e.target.value as RepeatSpec["endKind"] })}>
                  <option value="never">forever</option>
                  <option value="until">until</option>
                  <option value="count">for</option>
                </select>
                {repeat.endKind === "until" && (
                  <input type="date" value={repeat.until} min={startDay} onChange={(e) => setRepeat({ ...repeat, until: e.target.value })} />
                )}
                {repeat.endKind === "count" && (
                  <>
                    <input
                      type="number"
                      min={1}
                      className="num"
                      value={repeat.count}
                      onChange={(e) => setRepeat({ ...repeat, count: Math.max(1, Number(e.target.value) || 1) })}
                    />
                    <span>times</span>
                  </>
                )}
              </>
            )}
          </div>
        </Field>

        <Field label="With people" full hint="When the event ends, Qalendar logs that you were in touch with them">
          <div className="people-pick">
            {linked.map((c) => (
              <span key={c.id} className="chip">
                {fullName(c)}
                <button className="chip-x" type="button" onClick={() => set({ contactIds: f.contactIds.filter((x) => x !== c.id) })}>
                  ×
                </button>
              </span>
            ))}
            <select
              value=""
              onChange={(e) => e.target.value && set({ contactIds: [...f.contactIds, e.target.value] })}
            >
              <option value="">+ Add person</option>
              {available.map((c) => (
                <option key={c.id} value={c.id}>
                  {fullName(c)}
                </option>
              ))}
            </select>
            {f.contactIds.length > 0 && (
              <label className="inline-check">
                <input type="checkbox" checked={f.counts_as_contact} onChange={(e) => set({ counts_as_contact: e.target.checked })} />
                Counts as keeping in touch
              </label>
            )}
          </div>
        </Field>
        <Field label="Notes" full>
          <textarea rows={3} value={f.notes} onChange={(e) => set({ notes: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}
