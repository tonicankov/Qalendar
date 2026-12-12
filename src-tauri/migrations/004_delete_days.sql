-- 0.1.4: delete a single day of a repeating checklist item.
-- Comma-separated YYYY-MM-DD days on which the item is not shown.
ALTER TABLE checklist_items ADD COLUMN skip_days TEXT;
