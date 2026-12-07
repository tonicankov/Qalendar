// Keep-in-touch rules (FR-KIT-03..07). Pure functions, unit-tested.
import { addDays, daysBetween } from "./dates";

export type KitStatus = "overdue" | "due_soon" | "ok" | "snoozed" | "none";

export interface KitInput {
  cadenceDays: number | null;
  lastContacted: string | null; // YYYY-MM-DD
  createdOn: string; // YYYY-MM-DD
  snoozedUntil: string | null;
}

export interface KitResult {
  status: KitStatus;
  dueDate: string | null;
  daysOverdue: number; // > 0 when overdue
  daysSinceContact: number | null;
}

export function computeKit(input: KitInput, today: string, dueSoonDays = 3): KitResult {
  const daysSinceContact = input.lastContacted ? daysBetween(input.lastContacted, today) : null;
  if (!input.cadenceDays || input.cadenceDays <= 0) {
    return { status: "none", dueDate: null, daysOverdue: 0, daysSinceContact };
  }
  const base = input.lastContacted ?? input.createdOn;
  const dueDate = addDays(base, input.cadenceDays);
  if (input.snoozedUntil && input.snoozedUntil > today) {
    return { status: "snoozed", dueDate, daysOverdue: 0, daysSinceContact };
  }
  const delta = daysBetween(dueDate, today); // positive = past due
  if (delta > 0) return { status: "overdue", dueDate, daysOverdue: delta, daysSinceContact };
  if (-delta <= dueSoonDays) return { status: "due_soon", dueDate, daysOverdue: 0, daysSinceContact };
  return { status: "ok", dueDate, daysOverdue: 0, daysSinceContact };
}

export const CADENCE_OPTIONS: { label: string; days: number | null }[] = [
  { label: "No reminder", days: null },
  { label: "Every 3 days", days: 3 },
  { label: "Weekly", days: 7 },
  { label: "Every 2 weeks", days: 14 },
  { label: "Monthly", days: 30 },
  { label: "Every 2 months", days: 60 },
  { label: "Quarterly", days: 90 },
  { label: "Every 6 months", days: 182 },
  { label: "Yearly", days: 365 },
];

export function cadenceLabel(days: number | null): string {
  const hit = CADENCE_OPTIONS.find((c) => c.days === days);
  return hit ? hit.label : `Every ${days} days`;
}

export const CHANNELS = ["In person", "Call", "Message", "Email", "Video", "Social"] as const;

export function relativeDays(n: number | null): string {
  if (n === null) return "Never";
  if (n === 0) return "Today";
  if (n === 1) return "Yesterday";
  if (n < 0) return `in ${-n} days`;
  return `${n} days ago`;
}
