import { useEffect, useState } from "react";
import { useDataVersion } from "../db";
import { CADENCE_OPTIONS } from "../domain/kit";
import {
  Contact,
  deleteRelationshipType,
  fullName,
  listContacts,
  listRelationshipTypes,
  RelationshipType,
  saveRelationshipType,
  setArchived,
} from "../repo/contacts";
import { Category, deleteCategory, listCategories, saveCategory } from "../repo/events";
import { getAllSettings, setSetting } from "../repo/settings";
import { autostartEnabled, backupToFile, dataFolder, exportJson, restoreFromFile, setAutostart } from "../system";
import { bump } from "../db";
import { confirmAction, Field } from "../components/ui";

export function SettingsScreen(props: { onSettingsChanged: () => void }) {
  const version = useDataVersion();
  const [s, setS] = useState<Record<string, string>>({});
  const [cats, setCats] = useState<Category[]>([]);
  const [types, setTypes] = useState<RelationshipType[]>([]);
  const [archived, setArchivedList] = useState<Contact[]>([]);
  const [auto, setAuto] = useState(false);
  const [folder, setFolder] = useState("");
  const [msg, setMsg] = useState("");

  useEffect(() => {
    void getAllSettings().then(setS);
    void listCategories().then(setCats);
    void listRelationshipTypes().then(setTypes);
    void listContacts(true).then((c) => setArchivedList(c.filter((x) => x.archived_at)));
  }, [version]);
  useEffect(() => {
    void autostartEnabled().then(setAuto);
    void dataFolder().then(setFolder).catch(() => setFolder(""));
  }, []);

  const update = async (key: string, value: string) => {
    await setSetting(key, value);
    setS({ ...s, [key]: value });
    props.onSettingsChanged();
    bump();
  };

  return (
    <div className="screen">
      <div className="screen-head">
        <h1>Settings</h1>
      </div>
      {msg && <div className="toast" onClick={() => setMsg("")}>{msg}</div>}

      <div className="settings-grid">
        <section className="card">
          <h3>Startup</h3>
          <label className="inline-check">
            <input
              type="checkbox"
              checked={auto}
              onChange={async (e) => {
                await setAutostart(e.target.checked);
                setAuto(await autostartEnabled());
              }}
            />
            Start Qalendar when Windows starts (it waits in the system tray)
          </label>
          <p className="muted small">Closing the window keeps Qalendar running in the tray so reminders still arrive. Use the tray menu to quit.</p>
          <Field label="Theme">
            <select value={s.theme ?? "system"} onChange={(e) => void update("theme", e.target.value)}>
              <option value="system">Follow Windows</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </Field>
        </section>

        <section className="card">
          <h3>Reminders</h3>
          <div className="form-grid">
            <Field label="Day starts at" hint="Ticks before this hour count for the previous day">
              <select value={s.day_start_hour ?? "4"} onChange={(e) => void update("day_start_hour", e.target.value)}>
                {Array.from({ length: 7 }, (_, h) => (
                  <option key={h} value={String(h)}>
                    {String(h).padStart(2, "0")}:00
                  </option>
                ))}
              </select>
            </Field>
            <Field label="'Due soon' window (days)">
              <input type="number" min={0} max={30} value={s.due_soon_days ?? "3"} onChange={(e) => void update("due_soon_days", e.target.value)} />
            </Field>
            <Field label="Keep-in-touch digest at" hint="Empty = off">
              <input type="time" value={s.digest_time ?? ""} onChange={(e) => void update("digest_time", e.target.value)} />
            </Field>
            <Field label="Checklist reminder at" hint="Only if items are left; empty = off">
              <input type="time" value={s.checklist_reminder_time ?? ""} onChange={(e) => void update("checklist_reminder_time", e.target.value)} />
            </Field>
          </div>
        </section>

        <section className="card">
          <h3>Calendar categories</h3>
          {cats.map((c) => (
            <div key={c.id} className="setting-row">
              <input type="color" value={c.color} onChange={(e) => void saveCategory({ ...c, color: e.target.value })} />
              <input defaultValue={c.name} onBlur={(e) => e.target.value.trim() && e.target.value !== c.name && void saveCategory({ ...c, name: e.target.value.trim() })} />
              <button className="link-btn danger" onClick={() => confirmAction(`Delete category "${c.name}"? Its events stay, uncategorised.`) && void deleteCategory(c.id)}>
                Delete
              </button>
            </div>
          ))}
          <button className="btn" onClick={() => void saveCategory({ name: "New category", color: "#8a63d2" })}>
            Add category
          </button>
        </section>

        <section className="card">
          <h3>Relationship types</h3>
          <p className="muted small">The default keep-in-touch cadence applies to new people of that type.</p>
          {types.map((t) => (
            <div key={t.id} className="setting-row">
              <input defaultValue={t.name} onBlur={(e) => e.target.value.trim() && e.target.value !== t.name && void saveRelationshipType({ ...t, name: e.target.value.trim() })} />
              <select
                value={t.default_cadence_days ?? ""}
                onChange={(e) => void saveRelationshipType({ ...t, default_cadence_days: e.target.value ? Number(e.target.value) : null })}
              >
                {CADENCE_OPTIONS.map((o) => (
                  <option key={o.label} value={o.days ?? ""}>
                    {o.label}
                  </option>
                ))}
              </select>
              <button className="link-btn danger" onClick={() => confirmAction(`Delete "${t.name}"?`) && void deleteRelationshipType(t.id)}>
                Delete
              </button>
            </div>
          ))}
          <button className="btn" onClick={() => void saveRelationshipType({ name: `Type ${types.length + 1}`, default_cadence_days: 30 })}>
            Add type
          </button>
        </section>

        <section className="card">
          <h3>Backups and data</h3>
          <p className="muted small">
            Qalendar backs up automatically once a day and keeps the last 14 copies. Data folder: <code>{folder}</code>
          </p>
          <div className="btn-row">
            <button
              className="btn"
              onClick={async () => {
                const p = await backupToFile();
                if (p) setMsg(`Backup saved to ${p}`);
              }}
            >
              Back up to file...
            </button>
            <button
              className="btn"
              onClick={async () => {
                if (confirmAction("Restoring replaces all current data with the backup and restarts Qalendar. Continue?")) {
                  await restoreFromFile();
                }
              }}
            >
              Restore from backup...
            </button>
            <button
              className="btn"
              onClick={async () => {
                const p = await exportJson();
                if (p) setMsg(`Exported to ${p}`);
              }}
            >
              Export JSON...
            </button>
          </div>
        </section>

        {archived.length > 0 && (
          <section className="card">
            <h3>Archived people</h3>
            {archived.map((c) => (
              <div key={c.id} className="setting-row">
                <span>{fullName(c)}</span>
                <span className="spacer" />
                <button className="link-btn" onClick={() => void setArchived(c.id, false)}>
                  Restore
                </button>
              </div>
            ))}
          </section>
        )}

        <section className="card">
          <h3>Keyboard shortcuts</h3>
          <ul className="plain small">
            <li><kbd>Ctrl</kbd>+<kbd>1</kbd>–<kbd>6</kbd> switch screens</li>
            <li><kbd>Ctrl</kbd>+<kbd>K</kbd> search people and events</li>
            <li><kbd>Ctrl</kbd>+<kbd>N</kbd> new event</li>
            <li><kbd>Esc</kbd> close a dialog</li>
          </ul>
        </section>
      </div>
    </div>
  );
}
