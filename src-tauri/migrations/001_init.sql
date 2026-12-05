-- Qalendar schema v1. Ids are text UUIDs; timestamps are ISO 8601 text.
-- Event times are stored as local wall-clock time (YYYY-MM-DDTHH:MM) because the
-- app is single-user and offline; calendar days are YYYY-MM-DD.

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE relationship_types (
  id                   TEXT PRIMARY KEY,
  name                 TEXT NOT NULL UNIQUE COLLATE NOCASE,
  default_cadence_days INTEGER,
  sort_order           INTEGER NOT NULL DEFAULT 0,
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL
);

CREATE TABLE contacts (
  id                   TEXT PRIMARY KEY,
  first_name           TEXT NOT NULL,
  last_name            TEXT NOT NULL DEFAULT '',
  nickname             TEXT,
  email                TEXT,
  phone                TEXT,
  company              TEXT,
  role                 TEXT,
  relationship_type_id TEXT REFERENCES relationship_types(id) ON DELETE SET NULL,
  cadence_days         INTEGER,
  where_met            TEXT,
  date_met             TEXT,
  birthday             TEXT,
  useful_for           TEXT,
  notes                TEXT,
  next_followup_date   TEXT,
  next_followup_note   TEXT,
  snoozed_until        TEXT,
  introduced_by_id     TEXT REFERENCES contacts(id) ON DELETE SET NULL,
  archived_at          TEXT,
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL
);

CREATE TABLE tags (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL COLLATE NOCASE,
  kind       TEXT NOT NULL DEFAULT 'general', -- 'general' or 'useful_for'
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (name, kind)
);

CREATE TABLE contact_tags (
  contact_id TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  tag_id     TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (contact_id, tag_id)
);

CREATE TABLE skills (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE contact_skills (
  contact_id TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  skill_id   TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
  level      INTEGER CHECK (level IS NULL OR level BETWEEN 1 AND 5),
  note       TEXT,
  PRIMARY KEY (contact_id, skill_id)
);

CREATE TABLE interactions (
  id          TEXT PRIMARY KEY,
  contact_id  TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  occurred_on TEXT NOT NULL,
  channel     TEXT NOT NULL,
  note        TEXT,
  event_id    TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX ix_interactions_contact ON interactions (contact_id, occurred_on);
CREATE UNIQUE INDEX ux_interactions_event ON interactions (contact_id, event_id, occurred_on)
  WHERE event_id IS NOT NULL;

CREATE TABLE categories (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  color      TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE events (
  id                TEXT PRIMARY KEY,
  title             TEXT NOT NULL,
  start_at          TEXT NOT NULL,
  end_at            TEXT NOT NULL,
  all_day           INTEGER NOT NULL DEFAULT 0,
  location          TEXT,
  notes             TEXT,
  category_id       TEXT REFERENCES categories(id) ON DELETE SET NULL,
  rrule             TEXT,           -- e.g. FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20270101
  exdates           TEXT,           -- comma-separated local start times skipped in a series
  reminder_minutes  INTEGER,        -- null = no reminder
  counts_as_contact INTEGER NOT NULL DEFAULT 1,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
CREATE INDEX ix_events_start ON events (start_at);

CREATE TABLE event_contacts (
  event_id   TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  contact_id TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  PRIMARY KEY (event_id, contact_id)
);

CREATE TABLE fired_reminders (
  key      TEXT PRIMARY KEY,
  fired_at TEXT NOT NULL
);

CREATE TABLE checklist_items (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  note        TEXT,
  group_name  TEXT,
  points      INTEGER NOT NULL DEFAULT 1 CHECK (points BETWEEN 1 AND 5),
  weekdays    INTEGER NOT NULL DEFAULT 127, -- bit 0 = Monday ... bit 6 = Sunday
  sort_order  INTEGER NOT NULL DEFAULT 0,
  active_from TEXT NOT NULL,                -- first day the item counts
  retired_at  TEXT,                         -- first day it no longer counts
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE TABLE checklist_completions (
  item_id      TEXT NOT NULL REFERENCES checklist_items(id) ON DELETE CASCADE,
  day          TEXT NOT NULL,
  score        INTEGER NOT NULL CHECK (score >= 0),
  completed_at TEXT,
  PRIMARY KEY (item_id, day)
);
CREATE INDEX ix_completions_day ON checklist_completions (day);

CREATE TABLE smart_lists (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  filter_json TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

-- Defaults
INSERT INTO relationship_types (id, name, default_cadence_days, sort_order, created_at, updated_at) VALUES
  ('rt-friend',       'Friend',       30,   1, datetime('now'), datetime('now')),
  ('rt-family',       'Family',       14,   2, datetime('now'), datetime('now')),
  ('rt-colleague',    'Colleague',    90,   3, datetime('now'), datetime('now')),
  ('rt-professional', 'Professional', 90,   4, datetime('now'), datetime('now')),
  ('rt-mentor',       'Mentor',       60,   5, datetime('now'), datetime('now')),
  ('rt-other',        'Other',        NULL, 6, datetime('now'), datetime('now'));

INSERT INTO categories (id, name, color, sort_order, created_at, updated_at) VALUES
  ('cat-life', 'Life', '#2f9e6e', 1, datetime('now'), datetime('now')),
  ('cat-work', 'Work', '#3b6fd8', 2, datetime('now'), datetime('now'));

INSERT INTO settings (key, value) VALUES
  ('day_start_hour', '4'),
  ('due_soon_days', '3'),
  ('digest_time', '09:00'),
  ('checklist_reminder_time', '21:00'),
  ('theme', 'system'),
  ('autostart_initialized', '0');
