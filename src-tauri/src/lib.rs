use std::fs;
use std::path::PathBuf;

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, WindowEvent};
use tauri_plugin_autostart::MacosLauncher;
use tauri_plugin_sql::{Migration, MigrationKind};

/// Must match the connection string used by the frontend (`Database.load`).
const DB_URL: &str = "sqlite:qalendar.db";
const DB_FILE: &str = "qalendar.db";
const RESTORE_FILE: &str = "qalendar.db.restore";
const MINIMIZED_ARG: &str = "--minimized";

/// Folder that holds the database. tauri-plugin-sql resolves relative
/// sqlite paths against the app config dir, so backups and restores use it too.
fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// If the user picked a backup to restore, swap it in before the database opens.
fn apply_pending_restore(app: &AppHandle) -> Result<(), String> {
    let dir = data_dir(app)?;
    let restore = dir.join(RESTORE_FILE);
    if !restore.exists() {
        return Ok(());
    }
    for name in [DB_FILE.to_string(), format!("{DB_FILE}-wal"), format!("{DB_FILE}-shm")] {
        let p = dir.join(name);
        if p.exists() {
            fs::remove_file(&p).map_err(|e| e.to_string())?;
        }
    }
    fs::rename(&restore, dir.join(DB_FILE)).map_err(|e| e.to_string())
}

/// Returns a fresh path for an automatic backup slot, deleting any old file there.
#[tauri::command]
fn backup_slot_path(app: AppHandle, name: String) -> Result<String, String> {
    let safe: String = name
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    if safe.is_empty() {
        return Err("invalid backup name".into());
    }
    let dir = data_dir(&app)?.join("backups");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(format!("{safe}.db"));
    if path.exists() {
        fs::remove_file(&path).map_err(|e| e.to_string())?;
    }
    Ok(path.to_string_lossy().into_owned())
}

/// Removes a file the user chose as a manual backup target (SQLite's
/// VACUUM INTO refuses to overwrite an existing file).
#[tauri::command]
fn remove_file_if_exists(path: String) -> Result<(), String> {
    let p = PathBuf::from(&path);
    if p.is_file() {
        fs::remove_file(&p).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Copies a backup next to the database; it replaces the database on next start.
#[tauri::command]
fn stage_restore(app: AppHandle, path: String) -> Result<(), String> {
    let src = PathBuf::from(&path);
    if !src.is_file() {
        return Err("backup file not found".into());
    }
    let dest = data_dir(&app)?.join(RESTORE_FILE);
    fs::copy(&src, &dest).map_err(|e| e.to_string())?;
    Ok(())
}

/// Writes a text file the user chose in a save dialog (JSON export).
#[tauri::command]
fn write_text_file(path: String, contents: String) -> Result<(), String> {
    fs::write(PathBuf::from(&path), contents).map_err(|e| e.to_string())
}

#[tauri::command]
fn data_folder(app: AppHandle) -> Result<String, String> {
    Ok(data_dir(&app)?.to_string_lossy().into_owned())
}

#[tauri::command]
fn restart_app(app: AppHandle) {
    app.restart();
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let migrations = vec![
        Migration {
            version: 1,
            description: "initial schema",
            sql: include_str!("../migrations/001_init.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "patch 0.1.1",
            sql: include_str!("../migrations/002_patch.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 3,
            description: "job applications",
            sql: include_str!("../migrations/003_jobs.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 4,
            description: "delete single days of checklist items",
            sql: include_str!("../migrations/004_delete_days.sql"),
            kind: MigrationKind::Up,
        },
    ];

    tauri::Builder::default()
        // Must be first: a second launch focuses the running instance instead.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main(app);
        }))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec![MINIMIZED_ARG]),
        ))
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations(DB_URL, migrations)
                .build(),
        )
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            backup_slot_path,
            remove_file_if_exists,
            write_text_file,
            stage_restore,
            data_folder,
            restart_app,
            quit_app
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            if let Err(e) = apply_pending_restore(&handle) {
                eprintln!("restore failed: {e}");
            }

            let open = MenuItem::with_id(app, "open", "Open Qalendar", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit Qalendar", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &quit])?;
            let mut tray = TrayIconBuilder::with_id("main-tray")
                .tooltip("Qalendar")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => show_main(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main(tray.app_handle());
                    }
                });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;

            // Started by Windows at login: stay in the tray. Otherwise show the window.
            let started_minimized = std::env::args().any(|a| a == MINIMIZED_ARG);
            if !started_minimized {
                show_main(&handle);
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the window keeps Qalendar running in the tray, like Discord.
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Qalendar");
}
