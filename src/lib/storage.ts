import { isTauri } from "@tauri-apps/api/core";
import { api } from "./api";
import { PreferenceJournal } from "./preference-journal";

const prefix = "michoplay-";
let journal: PreferenceJournal | null = null;
function preferences() {
  return journal ??= new PreferenceJournal(localStorage, (key, value) => isTauri() ? api.appDataSave(key, value) : Promise.resolve());
}

export async function hydrateStoredData() {
  if (!isTauri()) return;
  try {
    let saved = await api.appDataLoad();
    const legacy: Record<string, string> = {};
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (!key?.startsWith(prefix) || key === "michoplay-pending-writes") continue;
      const value = localStorage.getItem(key);
      const dataKey = key.slice(prefix.length);
      if (value !== null && !(dataKey in saved)) legacy[dataKey] = value;
    }
    if (Object.keys(legacy).length) { await api.appDataMigrate(legacy); saved = await api.appDataLoad(); }
    preferences().hydrate(saved);
    await flushStoredData();
  } catch { /* The journal remains authoritative until the native store recovers. */ }
}

export function stored<T>(key: string, fallback: T): T {
  try { const value = preferences().read(key); return value ? JSON.parse(value) as T : fallback; } catch { return fallback; }
}
export function saveStoredData(key: string, serializedValue: string) {
  preferences().write(key, serializedValue);
  void preferences().flush().catch(() => {
    window.dispatchEvent(new Event("michoplay-storage-pending"));
  });
}
export function flushStoredData() { return preferences().flush(); }
export function storageStatus() { return preferences().status(); }
