import { useCallback, useEffect, useMemo, useState } from "react";
import { db, useDataVersion } from "./db";
import { formatDay, logicalToday } from "./domain/dates";
import { Contact, fullName, listContacts } from "./repo/contacts";
import { Category, EventFull, listCategories, listEvents } from "./repo/events";
import { getAllSettings } from "./repo/settings";
import { dailyBackup, initAutostart, startScheduler } from "./system";
import { Modal } from "./components/ui";
import { TodayScreen } from "./screens/Today";
import { CalendarScreen, defaultDraft, EventEditor } from "./screens/Calendar";
import { PeopleScreen } from "./screens/People";
import { KeepInTouchScreen } from "./screens/KeepInTouch";
import { ChecklistScreen } from "./screens/Checklist";
import { SettingsScreen } from "./screens/Settings";
import { JobsScreen } from "./screens/Jobs";

type Screen = "today" | "calendar" | "people" | "kit" | "checklist" | "jobs" | "settings";

const NAV: { id: Screen; label: string; icon: string }[] = [
  { id: "today", label: "Today", icon: "◎" },
  { id: "calendar", label: "Calendar", icon: "▦" },
  { id: "people", label: "People", icon: "◍" },
  { id: "kit", label: "Keep in touch", icon: "↻" },
  { id: "checklist", label: "Checklist", icon: "✓" },
  { id: "jobs", label: "Job applications", icon: "▤" },
  { id: "settings", label: "Settings", icon: "⚙" },
];

export function App() {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [screen, setScreen] = useState<Screen>("today");
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [clock, setClock] = useState(() => new Date());
  const [openPerson, setOpenPerson] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [newEvent, setNewEvent] = useState(false);

  const loadSettings = useCallback(() => void getAllSettings().then(setSettings), []);

  useEffect(() => {
    (async () => {
      try {
        await db();
        setSettings(await getAllSettings());
        setReady(true);
        // Background work must never block the UI.
        dailyBackup().catch((e) => console.error("backup", e));
        initAutostart().catch((e) => console.error("autostart", e));
        startScheduler();
      } catch (e) {
        setError(String(e));
      }
    })();
    const t = setInterval(() => setClock(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);

  // Theme: follow Windows unless overridden.
  useEffect(() => {
    const theme = settings.theme ?? "system";
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = theme === "dark" || (theme === "system" && mq.matches);
      document.documentElement.dataset.theme = dark ? "dark" : "light";
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [settings.theme]);

  const today = logicalToday(clock, Number(settings.day_start_hour ?? "4"));
  const dueSoonDays = Number(settings.due_soon_days ?? "3");

  const go = (s: string) => setScreen(s as Screen);
  const openPersonById = (id: string) => {
    setOpenPerson(id);
    setScreen("people");
  };

  // The Job applications tab can be turned off in Settings.
  const jobsOn = (settings.jobs_tab ?? "1") !== "0";
  const nav = NAV.filter((n) => n.id !== "jobs" || jobsOn);
  useEffect(() => {
    if (!jobsOn && screen === "jobs") setScreen("settings");
  }, [jobsOn, screen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey) return;
      const n = Number(e.key);
      if (n >= 1 && n <= nav.length) {
        e.preventDefault();
        setScreen(nav[n - 1].id);
      } else if (e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
      } else if (e.key.toLowerCase() === "n" && !e.shiftKey) {
        e.preventDefault();
        setNewEvent(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [jobsOn]);

  if (error) {
    return (
      <div className="boot">
        <h2>Qalendar could not open its database</h2>
        <pre>{error}</pre>
      </div>
    );
  }
  if (!ready) return <div className="boot">Loading Qalendar...</div>;

  return (
    <div className="app">
      <nav className="sidebar">
        <div className="brand">
          <span className="brand-q">Q</span>alendar
        </div>
        {nav.map((n, i) => (
          <button
            key={n.id}
            className={`nav-item ${screen === n.id ? "active" : ""}`}
            onClick={() => setScreen(n.id)}
            title={`Ctrl+${i + 1}`}
          >
            <span className="nav-icon">{n.icon}</span>
            {n.label}
          </button>
        ))}
        <span className="spacer" />
        <button className="nav-item search-btn" onClick={() => setSearchOpen(true)}>
          <span className="nav-icon">⌕</span>Search <kbd>Ctrl K</kbd>
        </button>
        <div className="sidebar-date">{formatDay(today)}</div>
      </nav>
      <main className="content">
        {screen === "today" && <TodayScreen today={today} dueSoonDays={dueSoonDays} onOpenPerson={openPersonById} onGo={go} />}
        {screen === "calendar" && <CalendarScreen today={today} onOpenPerson={openPersonById} />}
        {screen === "people" && (
          <PeopleScreen today={today} dueSoonDays={dueSoonDays} openId={openPerson} onOpened={() => setOpenPerson(null)} />
        )}
        {screen === "kit" && <KeepInTouchScreen today={today} dueSoonDays={dueSoonDays} onOpenPerson={openPersonById} />}
        {screen === "checklist" && <ChecklistScreen today={today} />}
        {screen === "jobs" && <JobsScreen today={today} />}
        {screen === "settings" && <SettingsScreen onSettingsChanged={loadSettings} />}
      </main>
      {searchOpen && (
        <SearchPalette
          onClose={() => setSearchOpen(false)}
          onPerson={(id) => {
            setSearchOpen(false);
            openPersonById(id);
          }}
          onEvent={() => {
            setSearchOpen(false);
            setScreen("calendar");
          }}
        />
      )}
      {newEvent && <QuickEvent today={today} onClose={() => setNewEvent(false)} />}
    </div>
  );
}

function QuickEvent(props: { today: string; onClose: () => void }) {
  const [data, setData] = useState<{ cats: Category[]; contacts: Contact[] } | null>(null);
  useEffect(() => {
    void Promise.all([listCategories(), listContacts()]).then(([cats, contacts]) => setData({ cats, contacts }));
  }, []);
  if (!data) return null;
  return (
    <EventEditor
      target={{ event: null, occurrenceStart: null, draft: defaultDraft(props.today, data.cats) }}
      categories={data.cats}
      contacts={data.contacts}
      onClose={props.onClose}
    />
  );
}

function SearchPalette(props: { onClose: () => void; onPerson: (id: string) => void; onEvent: () => void }) {
  const version = useDataVersion();
  const [q, setQ] = useState("");
  const [people, setPeople] = useState<Contact[]>([]);
  const [events, setEvents] = useState<EventFull[]>([]);
  useEffect(() => {
    void Promise.all([listContacts(), listEvents()]).then(([p, e]) => {
      setPeople(p);
      setEvents(e);
    });
  }, [version]);
  const results = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return { people: [], events: [] };
    const hit = (hay: string) => words.every((w) => hay.includes(w));
    return {
      people: people
        .filter((c) =>
          hit(
            [fullName(c), c.company, c.role, c.useful_for, c.notes, ...c.tags, ...c.usefulTags, ...c.skills.map((s) => s.name)]
              .filter(Boolean)
              .join(" ")
              .toLowerCase(),
          ),
        )
        .slice(0, 8),
      events: events.filter((e) => hit([e.title, e.location, e.notes].filter(Boolean).join(" ").toLowerCase())).slice(0, 6),
    };
  }, [q, people, events]);
  return (
    <Modal title="Search" onClose={props.onClose}>
      <input
        autoFocus
        className="search search-big"
        placeholder="People, skills, tags, events..."
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && results.people[0]) props.onPerson(results.people[0].id);
        }}
      />
      {results.people.length > 0 && <div className="muted small search-sec">People</div>}
      {results.people.map((c) => (
        <button key={c.id} className="search-hit" onClick={() => props.onPerson(c.id)}>
          <b>{fullName(c)}</b>
          <span className="muted small">
            {[c.role, c.company].filter(Boolean).join(" at ")} {c.skills.map((s) => s.name).join(", ")}
          </span>
        </button>
      ))}
      {results.events.length > 0 && <div className="muted small search-sec">Events</div>}
      {results.events.map((e) => (
        <button key={e.id} className="search-hit" onClick={props.onEvent}>
          <b>{e.title}</b>
          <span className="muted small">{formatDay(e.start_at.slice(0, 10))}{e.rrule ? " · repeats" : ""}</span>
        </button>
      ))}
      {q && !results.people.length && !results.events.length && <p className="muted">No matches.</p>}
    </Modal>
  );
}
