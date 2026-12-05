import { describe, expect, it } from "vitest";
import { addDays, logicalToday, startOfWeek, endOfMonth, weekdayIndex } from "./dates";
import { computeKit } from "./kit";
import { ChecklistItem, isActiveOn, scoreRange, streak } from "./checklist";

describe("dates", () => {
  it("adds days across month ends", () => {
    expect(addDays("2026-11-30", 1)).toBe("2026-12-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
  it("rolls the day over at the configured hour", () => {
    expect(logicalToday(new Date(2026, 11, 5, 2, 30), 4)).toBe("2026-12-04");
    expect(logicalToday(new Date(2026, 11, 5, 4, 0), 4)).toBe("2026-12-05");
  });
  it("uses Monday as first weekday", () => {
    expect(weekdayIndex("2026-12-07")).toBe(0); // Monday
    expect(startOfWeek("2026-12-06")).toBe("2026-11-30"); // Sunday -> previous Monday
    expect(endOfMonth("2026-02-10")).toBe("2026-02-28");
  });
});

describe("keep in touch (AC-02)", () => {
  const base = { cadenceDays: 30, lastContacted: "2026-11-01", createdOn: "2026-01-01", snoozedUntil: null };
  it("is due on day 30 and overdue on day 31", () => {
    expect(computeKit(base, "2026-12-01").status).toBe("due_soon");
    expect(computeKit(base, "2026-12-01").dueDate).toBe("2026-12-01");
    expect(computeKit(base, "2026-11-28").status).toBe("due_soon");
    expect(computeKit(base, "2026-11-27").status).toBe("ok");
    const r = computeKit(base, "2026-12-02");
    expect(r.status).toBe("overdue");
    expect(r.daysOverdue).toBe(1);
  });
  it("counts from creation when never contacted", () => {
    expect(computeKit({ ...base, lastContacted: null, createdOn: "2026-10-01" }, "2026-11-05").status).toBe("overdue");
  });
  it("respects snooze and no cadence", () => {
    expect(computeKit({ ...base, snoozedUntil: "2026-12-10" }, "2026-12-05").status).toBe("snoozed");
    expect(computeKit({ ...base, cadenceDays: null }, "2026-12-05").status).toBe("none");
  });
});

describe("checklist", () => {
  const item = (p: Partial<ChecklistItem>): ChecklistItem => ({
    id: "a", title: "x", note: null, group_name: null, points: 5, weekdays: 127,
    sort_order: 0, active_from: "2026-12-01", retired_at: null, ...p,
  });
  it("honours weekdays, start and retirement (AC-04)", () => {
    const weekdaysOnly = item({ weekdays: 0b0011111 });
    expect(isActiveOn(weekdaysOnly, "2026-12-05")).toBe(false); // Saturday
    expect(isActiveOn(weekdaysOnly, "2026-12-04")).toBe(true);
    expect(isActiveOn(item({ retired_at: "2026-12-03" }), "2026-12-03")).toBe(false);
    expect(isActiveOn(item({ retired_at: "2026-12-03" }), "2026-12-02")).toBe(true);
    expect(isActiveOn(item({}), "2026-11-30")).toBe(false);
  });
  it("scores partial points", () => {
    const items = [item({ id: "deploy", points: 5 }), item({ id: "laundry", points: 1 })];
    const done = [
      { item_id: "deploy", day: "2026-12-01", score: 4, completed_at: null },
      { item_id: "laundry", day: "2026-12-01", score: 1, completed_at: null },
    ];
    const s = scoreRange(items, done, "2026-12-01", "2026-12-01");
    expect(s.earned).toBe(5);
    expect(s.possible).toBe(6);
    const two = scoreRange(items, done, "2026-12-01", "2026-12-02");
    expect(two.possible).toBe(12);
  });
  it("counts streaks of full scores", () => {
    const it1 = item({ points: 2 });
    const c = [
      { item_id: "a", day: "2026-12-02", score: 2, completed_at: null },
      { item_id: "a", day: "2026-12-03", score: 2, completed_at: null },
      { item_id: "a", day: "2026-12-04", score: 1, completed_at: null },
    ];
    expect(streak(it1, c, "2026-12-03")).toBe(2);
    expect(streak(it1, c, "2026-12-04")).toBe(2); // today unfinished does not break it
    expect(streak(it1, c, "2026-12-05")).toBe(0);
  });
});
