import { useEffect, useMemo, useState } from "react";
import { useDataVersion } from "../db";
import {
  ALL_WEEKDAYS,
  ChecklistItem,
  Completion,
  indexCompletions,
  isSkipped,
  itemsForDay,
  scoreFor,
  scoreRange,
  streak,
  weekdaysLabel,
} from "../domain/checklist";
import {
  addDays,
  endOfMonth,
  formatDay,
  formatShort,
  minDay,
  startOfMonth,
  startOfWeek,
  WEEKDAYS,
} from "../domain/dates";
import { listCompletions, listItems, deleteItem, deleteItemDay, deleteItemFrom, postponeItem, saveItem, setScore, unskip } from "../repo/checklist";
import { Empty, Field, Modal, PointsPicker, Ring } from "../components/ui";

const HISTORY_WEEKS = 18;

export function useChecklistData(today: string) {
  const version = useDataVersion();
  const [items, setItems] = useState<ChecklistItem[]>([]);
  const [completions, setCompletions] = useState<Completion[]>([]);
  useEffect(() => {
    const from = addDays(startOfWeek(today), -7 * HISTORY_WEEKS);
    void Promise.all([listItems(), listCompletions(from, addDays(today, 366))]).then(([i, c]) => {
      setItems(i);
      setCompletions(c);
    });
  }, [version, today]);
  return { items, completions };
}

export function rings(items: ChecklistItem[], completions: Completion[], day: string, today: string) {
  // Week and month only count days up to today; planned future items don't drag them down.
  return {
    day: scoreRange(items, completions, day, day),
    week: scoreRange(items, completions, startOfWeek(day), minDay(addDays(startOfWeek(day), 6), today)),
    month: scoreRange(items, completions, startOfMonth(day), minDay(endOfMonth(day), today)),
  };
}

function sub(s: { earned: number; possible: number }) {
  return s.possible ? `${s.earned} / ${s.possible} pts` : "nothing scheduled";
}

export function RingRow(props: { items: ChecklistItem[]; completions: Completion[]; day: string; today: string; size?: number }) {
  const r = rings(props.items, props.completions, props.day, props.today);
  return (
    <div className="ring-row">
      <Ring value={r.day.pct} label={props.day === props.today ? "Today" : formatShort(props.day)} sub={sub(r.day)} size={props.size} color="var(--ring-day)" />
      <Ring value={r.week.pct} label="This week" sub={sub(r.week)} size={props.size} color="var(--ring-week)" />
      <Ring value={r.month.pct} label="This month" sub={sub(r.month)} size={props.size} color="var(--ring-month)" />
    </div>
  );
}

/** The list of items for one day, with tick and partial points. */
export function DayList(props: {
  items: ChecklistItem[];
  completions: Completion[];
  day: string;
  today: string;
  onEdit?: (item: ChecklistItem) => void;
  compact?: boolean;
}) {
  const map = useMemo(() => indexCompletions(props.completions), [props.completions]);
  const dayItems = itemsForDay(props.items, props.day);
  if (!dayItems.length) {
    return <Empty title="Nothing on the checklist for this day">Add items in the Checklist screen.</Empty>;
  }
  const groups = new Map<string, ChecklistItem[]>();
  for (const it of dayItems) {
    const g = it.group_name ?? "";
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push(it);
  }
  return (
    <div className="check-list">
      {[...groups.entries()].map(([group, list]) => (
        <div key={group} className="check-group">
          {group && <div className="check-group-title">{group}</div>}
          {list.map((it) => {
            const score = scoreFor(map, it.id, props.day);
            const full = score >= it.points;
            const partial = score > 0 && !full;
            const st = streak(it, props.completions, props.today);
            if (isSkipped(map, it.id, props.day)) {
              return (
                <div key={it.id} className="check-row skipped">
                  <span className="check-box skip-box">✕</span>
                  <div className="check-main">
                    <div className="check-title">{it.title}</div>
                    <div className="check-note">Not done · {Math.min(score, it.points)} / {it.points} · moved to {formatShort(addDays(props.day, 1))}</div>
                  </div>
                  <button className="link-btn" onClick={() => void unskip(it, props.day)}>
                    Undo
                  </button>
                </div>
              );
            }
            if (props.day > props.today) {
              // Planned for a future day: nothing to score yet.
              return (
                <div key={it.id} className="check-row planned">
                  <span className="check-box plan-box" />
                  <div className="check-main">
                    <div className="check-title">{it.title}</div>
                    {!props.compact && it.note && <div className="check-note">{it.note}</div>}
                  </div>
                  <span className="muted small">{it.points} pt{it.points > 1 ? "s" : ""}</span>
                  {props.onEdit && (
                    <button className="link-btn" onClick={() => props.onEdit!(it)}>
                      Edit
                    </button>
                  )}
                </div>
              );
            }
            return (
              <div key={it.id} className={`check-row ${full ? "done" : ""}`}>
                <button
                  className={`check-box ${full ? "on" : partial ? "half" : ""}`}
                  onClick={() => void setScore(it.id, props.day, full ? 0 : it.points)}
                  aria-label={full ? `Untick ${it.title}` : `Tick ${it.title}`}
                >
                  {full ? "✓" : partial ? "◐" : ""}
                </button>
                <div className="check-main">
                  <div className="check-title">{it.title}</div>
                  {!props.compact && it.note && <div className="check-note">{it.note}</div>}
                </div>
                {!props.compact && st > 1 && <span className="streak" title="Days in a row at full points">{st} day streak</span>}
                <PointsPicker max={it.points} value={Math.min(score, it.points)} onChange={(v) => void setScore(it.id, props.day, v)} small />
                {!full && (
                  <button
                    className="x-btn"
                    title="Not done: move it to the next day"
                    aria-label={`Move ${it.title} to the next day`}
                    onClick={() => void postponeItem(it, props.day)}
                  >
                    ✕
                  </button>
                )}
                {props.onEdit && (
                  <button className="link-btn" onClick={() => props.onEdit!(it)}>
                    Edit
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function Heatmap(props: { items: ChecklistItem[]; completions: Completion[]; today: string; selected: string; onPick: (d: string) => void }) {
  const start = addDays(startOfWeek(props.today), -7 * (HISTORY_WEEKS - 1));
  const weeks: string[][] = [];
  for (let w = 0; w < HISTORY_WEEKS; w++) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(start, w * 7 + i)));
  }
  return (
    <div className="heatmap">
      <div className="heatmap-days">
        {WEEKDAYS.map((d, i) => (
          <span key={d}>{i % 2 === 0 ? d : ""}</span>
        ))}
      </div>
      {weeks.map((week) => (
        <div key={week[0]} className="heatmap-col">
          {week.map((day) => {
            if (day > props.today) return <span key={day} className="hm-cell hm-future" />;
            const s = scoreRange(props.items, props.completions, day, day);
            const level = s.pct === null ? -1 : s.pct === 0 ? 0 : s.pct < 0.34 ? 1 : s.pct < 0.67 ? 2 : s.pct < 1 ? 3 : 4;
            return (
              <button
                key={day}
                className={`hm-cell hm-${level} ${day === props.selected ? "hm-sel" : ""}`}
                title={`${formatDay(day)}: ${s.pct === null ? "nothing scheduled" : `${Math.round(s.pct * 100)}% (${s.earned}/${s.possible})`}`}
                onClick={() => props.onPick(day)}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
}

export function ChecklistScreen(props: { today: string }) {
  const [day, setDay] = useState(props.today);
  const { items, completions } = useChecklistData(props.today);
  const [editing, setEditing] = useState<ChecklistItem | "new" | null>(null);
  useEffect(() => setDay(props.today), [props.today]);

  const activeToday = items.filter((i) => !i.retired_at || i.retired_at > props.today);

  return (
    <div className="screen">
      <div className="screen-head">
        <h1>Daily checklist</h1>
        <div className="head-actions">
          <button className="btn" onClick={() => setDay(addDays(day, -1))}>‹</button>
          <button className="btn" onClick={() => setDay(props.today)} disabled={day === props.today}>
            Today
          </button>
          <button className="btn" onClick={() => setDay(addDays(day, 1))}>›</button>
          <button className="btn btn-primary" onClick={() => setEditing("new")}>
            Add item
          </button>
        </div>
      </div>
      <div className="sub-head">
        {formatDay(day)}
        {day < props.today && <span className="muted"> · scoring in retrospect</span>}
        {day > props.today && <span className="muted"> · planning ahead</span>}
      </div>

      <RingRow items={items} completions={completions} day={day} today={props.today} />

      <div className="two-col">
        <section className="card">
          <h3>Items</h3>
          <p className="muted small">
            Tick for full points, pick a partial score, or press ✕ on an undone item to move it to the next day.
          </p>
          {activeToday.length === 0 && items.length === 0 ? (
            <Empty title="No checklist items yet" action={<button className="btn btn-primary" onClick={() => setEditing("new")}>Add your first item</button>}>
              New items are for one day; pick weekdays to make them repeat.
            </Empty>
          ) : (
            <DayList items={items} completions={completions} day={day} today={props.today} onEdit={(it) => setEditing(it)} />
          )}
        </section>
        <section className="card">
          <h3>History</h3>
          <p className="muted small">Last {HISTORY_WEEKS} weeks. Click a day to review or rescore it.</p>
          <Heatmap items={items} completions={completions} today={props.today} selected={day} onPick={setDay} />
          <div className="legend">
            <span>Less</span>
            {[0, 1, 2, 3, 4].map((l) => (
              <span key={l} className={`hm-cell hm-${l}`} />
            ))}
            <span>More</span>
          </div>
        </section>
      </div>

      {editing && (
        <ItemEditor
          item={editing === "new" ? null : editing}
          today={props.today}
          day={day}
          groups={[...new Set(items.map((i) => i.group_name).filter(Boolean) as string[])]}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function ItemEditor(props: { item: ChecklistItem | null; today: string; day: string; groups: string[]; onClose: () => void }) {
  const it = props.item;
  const [title, setTitle] = useState(it?.title ?? "");
  const [note, setNote] = useState(it?.note ?? "");
  const [group, setGroup] = useState(it?.group_name ?? "");
  const [points, setPoints] = useState(it?.points ?? 1);
  // New items are one-offs for the day being viewed; pick weekdays to make them repeat.
  const [weekdays, setWeekdays] = useState(it?.weekdays ?? 0);
  const save = async () => {
    if (!title.trim()) return;
    await saveItem({ id: it?.id, title, note, group_name: group, points, weekdays, day: props.day }, props.today);
    props.onClose();
  };
  return (
    <Modal
      title={it ? "Edit checklist item" : "New checklist item"}
      onClose={props.onClose}
      footer={
        <>
          {it && it.weekdays === 0 && (
            <button className="btn btn-danger" onClick={async () => { await deleteItem(it); props.onClose(); }}>
              Delete
            </button>
          )}
          {it && it.weekdays !== 0 && (
            <>
              <button className="btn btn-danger" onClick={async () => { await deleteItemDay(it, props.day); props.onClose(); }}>
                Delete this day
              </button>
              <button className="btn btn-danger" onClick={async () => { await deleteItemFrom(it, props.day); props.onClose(); }}>
                Delete from this day on
              </button>
            </>
          )}
          <span className="spacer" />
          <button className="btn" onClick={props.onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={() => void save()} disabled={!title.trim()}>
            Save
          </button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Title" full>
          <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void save()} />
        </Field>
        <Field label="Points" full>
          <div className="points">
            {[1, 2, 3, 4, 5].map((p) => (
              <button key={p} type="button" className={`pt ${points === p ? "pt-on" : ""}`} onClick={() => setPoints(p)}>
                {p}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Group">
          <input list="groups" value={group} onChange={(e) => setGroup(e.target.value)} />
          <datalist id="groups">
            {props.groups.map((g) => (
              <option key={g} value={g} />
            ))}
          </datalist>
        </Field>
        <Field
          label={`Repeats: ${weekdays === 0 ? `no, only ${formatShort(it?.weekdays === 0 ? it.active_from : props.day)}` : weekdaysLabel(weekdays)}`}
        >
          <div className="weekday-pick">
            {WEEKDAYS.map((d, i) => (
              <button
                key={d}
                type="button"
                className={`wd ${weekdays & (1 << i) ? "wd-on" : ""}`}
                onClick={() => setWeekdays(weekdays ^ (1 << i))}
              >
                {d.slice(0, 2)}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Note" full>
          <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {it && it.active_from < props.today && (it.points !== points || it.weekdays !== weekdays) && (
          <p className="muted small field-full">
            Changing points or days applies from today; past days keep their old totals.
          </p>
        )}
      </div>
    </Modal>
  );
}
