import Database from "@tauri-apps/plugin-sql";
import { useSyncExternalStore } from "react";

// Must match DB_URL in src-tauri/src/lib.rs.
const DB_URL = "sqlite:qalendar.db";

let dbPromise: Promise<Database> | null = null;

export function db(): Promise<Database> {
  if (!dbPromise) {
    dbPromise = Database.load(DB_URL).then(async (d) => {
      await d.execute("PRAGMA foreign_keys = ON");
      await d.execute("PRAGMA journal_mode = WAL");
      return d;
    });
  }
  return dbPromise;
}

export async function select<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  const d = await db();
  return d.select<T[]>(sql, params);
}

export async function exec(sql: string, params: unknown[] = []): Promise<void> {
  const d = await db();
  await d.execute(sql, params);
}

export function uuid(): string {
  return crypto.randomUUID();
}

export function nowIso(): string {
  return new Date().toISOString();
}

// ---- change notification: screens re-load when data changes ----
let version = 0;
const listeners = new Set<() => void>();

export function bump(): void {
  version++;
  listeners.forEach((l) => l());
}

export function useDataVersion(): number {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => version,
  );
}
