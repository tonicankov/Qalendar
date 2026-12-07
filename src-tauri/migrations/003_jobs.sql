-- Job applications tab (0.1.3)
CREATE TABLE job_applications (
  id             TEXT PRIMARY KEY,
  company        TEXT NOT NULL,
  role           TEXT NOT NULL DEFAULT '',
  link           TEXT,
  location       TEXT,
  status         TEXT NOT NULL DEFAULT 'to_apply', -- to_apply, applied, interview, offer, rejected
  applied_on     TEXT,
  next_step      TEXT,
  next_step_date TEXT,
  notes          TEXT,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);
CREATE INDEX ix_jobs_status ON job_applications (status);

INSERT OR IGNORE INTO settings (key, value) VALUES ('jobs_tab', '1');
