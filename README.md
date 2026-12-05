# Qalendar

An offline Windows app for planning life and work, keeping track of your network, and running a point-based daily checklist.

- **Calendar**: day, week, month and agenda views; Life and Work categories; repeating events; reminders as Windows notifications; drag to move or resize.
- **People**: contacts with tags, skills (level 1-5), "useful for" notes and keywords, where you met and who introduced you. Search and filter by any of them, and save filters as smart lists.
- **Keep in touch**: a cadence per person (weekly, monthly, ...). Qalendar shows who is overdue or due soon, and logs contact automatically when an event with that person ends.
- **Daily checklist**: items worth 1-5 points, repeating every day or on chosen weekdays. Tick for full points or score partially (for example 4/5 for a deploy that ran a day late), also in retrospect. Progress rings show today, this week and this month, plus an 18-week history heatmap and streaks.
- **Runs in the background**: starts with Windows and lives in the system tray, like Discord. Closing the window keeps it running; quit from the tray menu.
- **Your data stays local**: one SQLite file in `%APPDATA%\com.tonicankov.qalendar`, backed up automatically every day (last 14 kept), plus manual backup, restore and JSON export.

## Install

Download `Qalendar_<version>_x64-setup.exe` from the latest [release](../../releases) and run it. It installs for the current user, no admin rights needed.

## Develop

Requirements: Node 20+, Rust (stable, MSVC toolchain on Windows) and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).

```bash
npm install
npm run tauri dev      # run the app with hot reload
npm test               # unit tests for the domain rules
npm run tauri build    # build the installer into src-tauri/target/release/bundle/nsis
```

Every push to `main` builds the Windows installer on GitHub Actions and publishes it as a release.

## Structure

```
src/
  domain/      pure rules: dates, keep-in-touch status, checklist scoring, recurrence (unit-tested)
  repo/        SQLite queries through tauri-plugin-sql
  screens/     Today, Calendar, People, Keep in touch, Checklist, Settings
  system.ts    backups, autostart, notifications, background reminder loop
src-tauri/
  src/lib.rs   tray, autostart, single instance, backup/restore commands
  migrations/  database schema
```

The specification this app implements lives in the "Personal Life & Network Planner" Claude doc.
