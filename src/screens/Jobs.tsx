import { useEffect, useMemo, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useDataVersion } from "../db";
import { formatShort } from "../domain/dates";
import { deleteJob, Job, JobInput, JobStatus, JOB_STATUSES, listJobs, saveJob, setJobStatus } from "../repo/jobs";
import { confirmAction, DateInput, Empty, Field, Modal } from "../components/ui";

export function JobsScreen(props: { today: string }) {
  const version = useDataVersion();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [filter, setFilter] = useState<JobStatus | "">("");
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<Job | "new" | null>(null);

  useEffect(() => {
    void listJobs().then(setJobs);
  }, [version]);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const j of jobs) c[j.status] = (c[j.status] ?? 0) + 1;
    return c;
  }, [jobs]);

  const shown = jobs.filter((j) => {
    if (filter && j.status !== filter) return false;
    if (!text.trim()) return true;
    const hay = [j.company, j.role, j.location, j.notes, j.next_step].filter(Boolean).join(" ").toLowerCase();
    return text.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
  });

  return (
    <div className="screen">
      <div className="screen-head">
        <h1>Job applications</h1>
        <div className="head-actions">
          <button className="btn btn-primary" onClick={() => setEditing("new")}>
            Add application
          </button>
        </div>
      </div>

      <div className="filters">
        <button className={`pill ${filter === "" ? "pill-on" : ""}`} onClick={() => setFilter("")}>
          All <span className="pill-n">{jobs.length}</span>
        </button>
        {JOB_STATUSES.map((s) => (
          <button key={s.id} className={`pill pill-${s.id} ${filter === s.id ? "pill-on" : ""}`} onClick={() => setFilter(filter === s.id ? "" : s.id)}>
            {s.label} <span className="pill-n">{counts[s.id] ?? 0}</span>
          </button>
        ))}
        <input className="search" placeholder="Search" value={text} onChange={(e) => setText(e.target.value)} />
      </div>

      {jobs.length === 0 ? (
        <div className="card">
          <Empty title="No applications yet" action={<button className="btn btn-primary" onClick={() => setEditing("new")}>Add application</button>} />
        </div>
      ) : (
        <div className="card jobs-card">
          <table className="jobs">
            <thead>
              <tr>
                <th>Company</th>
                <th>Role</th>
                <th>Status</th>
                <th>Applied</th>
                <th>Next step</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.map((j) => {
                const due = j.next_step_date && j.next_step_date <= props.today && j.status !== "rejected";
                return (
                  <tr key={j.id} onClick={() => setEditing(j)}>
                    <td className="job-company">
                      {j.company}
                      {j.location && <div className="muted small">{j.location}</div>}
                    </td>
                    <td>{j.role}</td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <select
                        className={`status-select st-${j.status}`}
                        value={j.status}
                        onChange={(e) => void setJobStatus(j, e.target.value as JobStatus, props.today)}
                      >
                        {JOB_STATUSES.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="muted">{j.applied_on ? formatShort(j.applied_on) : ""}</td>
                    <td className={due ? "job-due" : ""}>
                      {j.next_step}
                      {j.next_step_date && <span className="muted small"> · {formatShort(j.next_step_date)}</span>}
                    </td>
                    <td onClick={(e) => e.stopPropagation()}>
                      {j.link && (
                        <button className="link-btn" onClick={() => void openUrl(/^[a-z]+:/i.test(j.link!) ? j.link! : `https://${j.link}`).catch(() => undefined)}>
                          Open
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {shown.length === 0 && <p className="muted">No applications match.</p>}
        </div>
      )}

      {editing && <JobEditor job={editing === "new" ? null : editing} today={props.today} onClose={() => setEditing(null)} />}
    </div>
  );
}

function JobEditor(props: { job: Job | null; today: string; onClose: () => void }) {
  const j = props.job;
  const [f, setF] = useState<JobInput>(() => ({
    id: j?.id,
    company: j?.company ?? "",
    role: j?.role ?? "",
    link: j?.link ?? "",
    location: j?.location ?? "",
    status: j?.status ?? "to_apply",
    applied_on: j?.applied_on ?? "",
    next_step: j?.next_step ?? "",
    next_step_date: j?.next_step_date ?? "",
    notes: j?.notes ?? "",
  }));
  const set = (patch: Partial<JobInput>) => setF((o) => ({ ...o, ...patch }));
  const valid = f.company.trim().length > 0;
  const save = async () => {
    if (!valid) return;
    await saveJob(f, props.today);
    props.onClose();
  };
  return (
    <Modal
      title={j ? `${j.company}${j.role ? ` · ${j.role}` : ""}` : "Add application"}
      onClose={props.onClose}
      wide
      footer={
        <>
          {j && (
            <button
              className="btn btn-danger"
              onClick={async () => {
                if (confirmAction(`Delete the application at ${j.company}?`)) {
                  await deleteJob(j.id);
                  props.onClose();
                }
              }}
            >
              Delete
            </button>
          )}
          <span className="spacer" />
          <button className="btn" onClick={props.onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={!valid} onClick={() => void save()}>
            Save
          </button>
        </>
      }
    >
      <div className="form-grid three">
        <Field label="Company">
          <input autoFocus value={f.company} onChange={(e) => set({ company: e.target.value })} />
        </Field>
        <Field label="Role">
          <input value={f.role} onChange={(e) => set({ role: e.target.value })} />
        </Field>
        <Field label="Location">
          <input value={f.location ?? ""} onChange={(e) => set({ location: e.target.value })} />
        </Field>
        <Field label="Status">
          <select value={f.status} onChange={(e) => set({ status: e.target.value as JobStatus })}>
            {JOB_STATUSES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Applied on">
          <DateInput value={f.applied_on ?? ""} allowEmpty onChange={(v) => set({ applied_on: v })} />
        </Field>
        <Field label="Link">
          <input value={f.link ?? ""} onChange={(e) => set({ link: e.target.value })} />
        </Field>
        <Field label="Next step" full>
          <div className="next-step">
            <input value={f.next_step ?? ""} onChange={(e) => set({ next_step: e.target.value })} />
            <DateInput value={f.next_step_date ?? ""} allowEmpty onChange={(v) => set({ next_step_date: v })} />
          </div>
        </Field>
        <Field label="Notes" full>
          <textarea rows={4} value={f.notes ?? ""} onChange={(e) => set({ notes: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}
