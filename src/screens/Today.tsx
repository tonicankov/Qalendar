import { useEffect, useState } from "react";
import { useDataVersion } from "../db";
import { addDays, formatDay, formatShort, formatTime } from "../domain/dates";
import { relativeDays } from "../domain/kit";
import { fullName, logInteraction } from "../repo/contacts";
import { Category, EventFull, listCategories, listEvents, occurrences } from "../repo/events";
import { Empty, StatusBadge } from "../components/ui";
import { DayList, RingRow, useChecklistData } from "./Checklist";
import { usePeople } from "./People";

export function TodayScreen(props: {
  today: string;
  dueSoonDays: number;
  onOpenPerson: (id: string) => void;
  onGo: (screen: string) => void;
}) {
  const version = useDataVersion();
  const [events, setEvents] = useState<EventFull[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const { items, completions } = useChecklistData(props.today);
  const { contacts } = usePeople(props.today, props.dueSoonDays);
  useEffect(() => {
    void Promise.all([listEvents(), listCategories()]).then(([e, c]) => {
      setEvents(e);
      setCategories(c);
    });
  }, [version]);

  const todays = occurrences(events, props.today, addDays(props.today, 1));
  const tomorrow = occurrences(events, addDays(props.today, 1), addDays(props.today, 2));
  const color = (id: string | null) => categories.find((c) => c.id === id)?.color ?? "#7a7f8a";
  const attention = contacts
    .filter((c) => c.kit.status === "overdue" || c.kit.status === "due_soon")
    .sort((a, b) => b.kit.daysOverdue - a.kit.daysOverdue)
    .slice(0, 8);
  const followups = contacts.filter((c) => c.next_followup_date && c.next_followup_date <= props.today);
  const in7 = addDays(props.today, 7);
  const birthdays = contacts
    .filter((c) => c.birthday)
    .map((c) => {
      let next = `${props.today.slice(0, 4)}${c.birthday!.slice(4, 10)}`;
      if (next < props.today) next = `${Number(props.today.slice(0, 4)) + 1}${c.birthday!.slice(4, 10)}`;
      return { c, next };
    })
    .filter((b) => b.next <= in7)
    .sort((a, b) => a.next.localeCompare(b.next));

  return (
    <div className="screen">
      <div className="screen-head">
        <h1>{formatDay(props.today)}</h1>
      </div>
      <div className="today-grid">
        <section className="card span-2">
          <div className="card-head">
            <h3>Daily checklist</h3>
            <button className="link-btn" onClick={() => props.onGo("checklist")}>Open checklist</button>
          </div>
          <RingRow items={items} completions={completions} day={props.today} today={props.today} size={112} />
          <DayList items={items} completions={completions} day={props.today} today={props.today} compact />
        </section>

        <section className="card">
          <div className="card-head">
            <h3>Today</h3>
            <button className="link-btn" onClick={() => props.onGo("calendar")}>Calendar</button>
          </div>
          {todays.length === 0 ? (
            <p className="muted">Nothing scheduled today.</p>
          ) : (
            <ul className="agenda">
              {todays.map((o) => (
                <li key={o.event.id + o.start}>
                  <span className="dot" style={{ background: color(o.event.category_id) }} />
                  <span className="agenda-time">{o.event.all_day ? "All day" : `${formatTime(o.start)}–${formatTime(o.end)}`}</span>
                  <span>{o.event.title}</span>
                </li>
              ))}
            </ul>
          )}
          {tomorrow.length > 0 && (
            <>
              <div className="muted small agenda-sub">Tomorrow</div>
              <ul className="agenda">
                {tomorrow.slice(0, 4).map((o) => (
                  <li key={o.event.id + o.start}>
                    <span className="dot" style={{ background: color(o.event.category_id) }} />
                    <span className="agenda-time">{o.event.all_day ? "All day" : formatTime(o.start)}</span>
                    <span>{o.event.title}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <h3>Keep in touch</h3>
            <button className="link-btn" onClick={() => props.onGo("kit")}>See all</button>
          </div>
          {attention.length === 0 && followups.length === 0 ? (
            <p className="muted">Nobody needs a message today.</p>
          ) : (
            <ul className="plain kit-mini">
              {followups.map((c) => (
                <li key={"f" + c.id}>
                  <button className="link-btn" onClick={() => props.onOpenPerson(c.id)}>{fullName(c)}</button>
                  <span className="muted small">Follow up: {c.next_followup_note ?? ""}</span>
                </li>
              ))}
              {attention.map((c) => (
                <li key={c.id}>
                  <button className="link-btn" onClick={() => props.onOpenPerson(c.id)}>{fullName(c)}</button>
                  <span className="muted small">{relativeDays(c.kit.daysSinceContact)}</span>
                  <StatusBadge status={c.kit.status} daysOverdue={c.kit.daysOverdue} />
                  <button className="btn btn-sm" onClick={() => void logInteraction(c.id, props.today, "Message", null)}>
                    Contacted
                  </button>
                </li>
              ))}
            </ul>
          )}
          {birthdays.length > 0 && (
            <>
              <div className="muted small agenda-sub">Birthdays this week</div>
              <ul className="plain">
                {birthdays.map(({ c, next }) => (
                  <li key={c.id}>
                    <button className="link-btn" onClick={() => props.onOpenPerson(c.id)}>{fullName(c)}</button>{" "}
                    <span className="muted small">{next === props.today ? "today" : formatShort(next)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>
      {items.length === 0 && contacts.length === 0 && events.length === 0 && (
        <Empty title="Welcome to Qalendar">
          Start by adding checklist items, a few people you want to keep in touch with, or an event.
        </Empty>
      )}
    </div>
  );
}
