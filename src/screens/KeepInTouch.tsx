import { useState } from "react";
import { addDays, formatShort } from "../domain/dates";
import { cadenceLabel, relativeDays } from "../domain/kit";
import { ContactWithKit, fullName, logInteraction, snooze } from "../repo/contacts";
import { Avatar, Empty, StatusBadge } from "../components/ui";
import { LogInteractionModal, usePeople } from "./People";

export function KeepInTouchScreen(props: { today: string; dueSoonDays: number; onOpenPerson: (id: string) => void }) {
  const { contacts } = usePeople(props.today, props.dueSoonDays);
  const [logging, setLogging] = useState<ContactWithKit | null>(null);

  const overdue = contacts.filter((c) => c.kit.status === "overdue").sort((a, b) => b.kit.daysOverdue - a.kit.daysOverdue);
  const dueSoon = contacts
    .filter((c) => c.kit.status === "due_soon")
    .sort((a, b) => (a.kit.dueDate ?? "").localeCompare(b.kit.dueDate ?? ""));
  const followups = contacts
    .filter((c) => c.next_followup_date && c.next_followup_date <= addDays(props.today, 7))
    .sort((a, b) => (a.next_followup_date ?? "").localeCompare(b.next_followup_date ?? ""));
  const snoozed = contacts.filter((c) => c.kit.status === "snoozed");
  const tracked = contacts.filter((c) => c.kit.status !== "none").length;

  const row = (c: ContactWithKit, extra?: string) => (
    <div key={c.id} className="kit-row">
      <Avatar first={c.first_name} last={c.last_name} photo={c.photo} />
      <button className="kit-name link-btn" onClick={() => props.onOpenPerson(c.id)}>
        {fullName(c)}
      </button>
      <span className="muted small kit-last">
        Last: {relativeDays(c.kit.daysSinceContact)}
        {c.lastNote ? ` · ${c.lastNote}` : ""}
      </span>
      <span className="muted small">{extra ?? cadenceLabel(c.cadence_days)}</span>
      <StatusBadge status={c.kit.status} daysOverdue={c.kit.daysOverdue} />
      <div className="kit-actions">
        <button className="btn btn-primary btn-sm" onClick={() => void logInteraction(c.id, props.today, "Message", null)}>
          Contacted today
        </button>
        <button className="btn btn-sm" onClick={() => setLogging(c)}>
          Log...
        </button>
        {c.kit.status !== "snoozed" && (
          <button className="btn btn-sm" onClick={() => void snooze(c.id, addDays(props.today, 7))}>
            Snooze 7d
          </button>
        )}
        {c.kit.status === "snoozed" && (
          <button className="btn btn-sm" onClick={() => void snooze(c.id, null)}>
            Unsnooze
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="screen">
      <div className="screen-head">
        <h1>Keep in touch</h1>
        <div className="muted">
          {tracked} people tracked · {overdue.length} overdue · {dueSoon.length} due soon
        </div>
      </div>
      {tracked === 0 && followups.length === 0 ? (
        <Empty title="Nobody to keep in touch with yet">
          Give a person a cadence (for example monthly) in People and they appear here when it's time to reach out.
        </Empty>
      ) : (
        <>
          <section className="card">
            <h3>Overdue</h3>
            {overdue.length ? overdue.map((c) => row(c)) : <p className="muted">Nobody is overdue.</p>}
          </section>
          <section className="card">
            <h3>Due soon</h3>
            {dueSoon.length ? (
              dueSoon.map((c) => row(c, c.kit.dueDate ? `due ${formatShort(c.kit.dueDate)}` : undefined))
            ) : (
              <p className="muted">Nothing due in the next {props.dueSoonDays} days.</p>
            )}
          </section>
          {followups.length > 0 && (
            <section className="card">
              <h3>Follow-ups this week</h3>
              {followups.map((c) => row(c, `${formatShort(c.next_followup_date!)}: ${c.next_followup_note ?? "follow up"}`))}
            </section>
          )}
          {snoozed.length > 0 && (
            <section className="card">
              <h3>Snoozed</h3>
              {snoozed.map((c) => row(c, c.snoozed_until ? `until ${formatShort(c.snoozed_until)}` : undefined))}
            </section>
          )}
        </>
      )}
      {logging && (
        <LogInteractionModal contactId={logging.id} name={fullName(logging)} today={props.today} onClose={() => setLogging(null)} />
      )}
    </div>
  );
}
