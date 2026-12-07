-- Patch 0.1.1 (7 Dec 2026)

-- Checklist: an undone item can be skipped for a day (it then moves to the next day).
ALTER TABLE checklist_completions ADD COLUMN skipped INTEGER NOT NULL DEFAULT 0;

-- People: optional photo, stored as a small JPEG data URL.
ALTER TABLE contacts ADD COLUMN photo TEXT;

-- People: tags, useful-for keywords and skills become one list ("skills & keywords").
INSERT OR IGNORE INTO skills (id, name, created_at, updated_at)
  SELECT id, name, created_at, updated_at FROM tags;
INSERT OR IGNORE INTO contact_skills (contact_id, skill_id)
  SELECT ct.contact_id, s.id
  FROM contact_tags ct
  JOIN tags t ON t.id = ct.tag_id
  JOIN skills s ON s.name = t.name;
DELETE FROM contact_tags;
DELETE FROM tags;
UPDATE contact_skills SET level = NULL, note = NULL;

-- Relationship types are the user's own: drop the seeded ones nobody uses,
-- and cadence is set per person, never by type.
DELETE FROM relationship_types
  WHERE id IN ('rt-friend', 'rt-family', 'rt-colleague', 'rt-professional', 'rt-mentor', 'rt-other')
    AND id NOT IN (SELECT relationship_type_id FROM contacts WHERE relationship_type_id IS NOT NULL);
UPDATE relationship_types SET default_cadence_days = NULL;

-- Calendar: one basic category for all events (birthdays keep their own colour).
INSERT OR IGNORE INTO categories (id, name, color, sort_order, created_at, updated_at)
  VALUES ('cat-life', 'Events', '#3b6fd8', 1, datetime('now'), datetime('now'));
UPDATE categories SET name = 'Events', color = '#3b6fd8' WHERE id = 'cat-life';
UPDATE events SET category_id = 'cat-life';
DELETE FROM categories WHERE id <> 'cat-life';

-- Calendar: people are no longer linked to events.
DELETE FROM event_contacts;
