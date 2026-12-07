import { bump, exec, nowIso, select, uuid } from "../db";

export type JobStatus = "to_apply" | "applied" | "interview" | "offer" | "rejected";

export const JOB_STATUSES: { id: JobStatus; label: string }[] = [
  { id: "to_apply", label: "To apply" },
  { id: "applied", label: "Applied" },
  { id: "interview", label: "Interview" },
  { id: "offer", label: "Offer" },
  { id: "rejected", label: "Rejected" },
];

export function statusLabel(s: string): string {
  return JOB_STATUSES.find((x) => x.id === s)?.label ?? s;
}

export interface Job {
  id: string;
  company: string;
  role: string;
  link: string | null;
  location: string | null;
  status: JobStatus;
  applied_on: string | null;
  next_step: string | null;
  next_step_date: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export type JobInput = Omit<Job, "id" | "created_at" | "updated_at"> & { id?: string };

const ORDER = "CASE status WHEN 'offer' THEN 0 WHEN 'interview' THEN 1 WHEN 'applied' THEN 2 WHEN 'to_apply' THEN 3 ELSE 4 END";

export async function listJobs(): Promise<Job[]> {
  return select<Job>(`SELECT * FROM job_applications ORDER BY ${ORDER}, updated_at DESC`);
}

function clean(v: string | null | undefined): string | null {
  const t = (v ?? "").trim();
  return t === "" ? null : t;
}

/** Moving to "applied" (or later) without an applied date fills in `today`. */
export async function saveJob(j: JobInput, today: string): Promise<void> {
  const now = nowIso();
  const appliedOn = clean(j.applied_on) ?? (j.status !== "to_apply" ? today : null);
  const params = [
    j.company.trim(),
    j.role.trim(),
    clean(j.link),
    clean(j.location),
    j.status,
    appliedOn,
    clean(j.next_step),
    clean(j.next_step_date),
    clean(j.notes),
    now,
  ];
  if (j.id) {
    await exec(
      `UPDATE job_applications SET company=$1, role=$2, link=$3, location=$4, status=$5, applied_on=$6,
       next_step=$7, next_step_date=$8, notes=$9, updated_at=$10 WHERE id=$11`,
      [...params, j.id],
    );
  } else {
    await exec(
      `INSERT INTO job_applications (company, role, link, location, status, applied_on, next_step, next_step_date, notes,
       created_at, updated_at, id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10,$11)`,
      [...params, uuid()],
    );
  }
  bump();
}

export async function setJobStatus(job: Job, status: JobStatus, today: string): Promise<void> {
  await saveJob({ ...job, status }, today);
}

export async function deleteJob(id: string): Promise<void> {
  await exec("DELETE FROM job_applications WHERE id = $1", [id]);
  bump();
}
