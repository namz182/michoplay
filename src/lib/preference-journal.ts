type LocalStore = Pick<Storage, "getItem" | "setItem">;
type PendingWrite = { version: string };
const journalKey = "michoplay-pending-writes";

/**
 * Write-ahead journal: an older SQLite snapshot must never overwrite pending edits.
 *
 * The journal records only which keys have an unpersisted edit. Values live in
 * `michoplay-<key>`, where `write` already puts them — duplicating them here
 * grew the journal to megabytes, and since every save re-parsed and re-wrote the
 * whole thing, a single sync froze the main thread for seconds.
 */
export class PreferenceJournal {
  private local: LocalStore;
  private persist: (key: string, value: string) => Promise<void>;
  private flight: Promise<void> | null = null;
  private error: unknown = null;
  private cache: Record<string, PendingWrite> | null = null;
  constructor(local: LocalStore, persist: (key: string, value: string) => Promise<void>) { this.local = local; this.persist = persist; }

  private pending(): Record<string, PendingWrite> {
    if (this.cache) return this.cache;
    let raw: unknown;
    try { raw = JSON.parse(this.local.getItem(journalKey) ?? "{}"); }
    catch { throw new Error("Saved changes need recovery. Please restart MichoPlay."); }
    const entries: Record<string, PendingWrite> = {};
    if (raw && typeof raw === "object") {
      for (const [key, entry] of Object.entries(raw as Record<string, unknown>)) {
        if (!entry || typeof entry !== "object") continue;
        const record = entry as { version?: unknown; value?: unknown };
        // Journals written before values moved out still carry one. Keep it only
        // if the edit never reached its own key, then let it fall away.
        if (typeof record.value === "string" && this.local.getItem(`michoplay-${key}`) === null) {
          this.local.setItem(`michoplay-${key}`, record.value);
        }
        entries[key] = { version: typeof record.version === "string" ? record.version : crypto.randomUUID() };
      }
    }
    this.cache = entries;
    return entries;
  }

  private commit(pending: Record<string, PendingWrite>) {
    this.cache = pending;
    this.local.setItem(journalKey, JSON.stringify(pending));
  }

  read(key: string) {
    this.pending(); // Loads the journal once, recovering any legacy inline value.
    return this.local.getItem(`michoplay-${key}`);
  }

  write(key: string, value: string) {
    // Mark before storing: a marker without a matching edit only costs a
    // redundant persist, while an edit without a marker can be overwritten by
    // the next hydrate.
    this.commit({ ...this.pending(), [key]: { version: crypto.randomUUID() } });
    this.local.setItem(`michoplay-${key}`, value);
  }

  hydrate(saved: Record<string, string>) {
    const pending = this.pending();
    for (const [key, value] of Object.entries(saved)) if (!pending[key]) this.local.setItem(`michoplay-${key}`, value);
  }

  status() { return { pending: Object.keys(this.pending()).length, error: this.error }; }

  private settle(key: string, version: string) {
    const latest = this.pending();
    if (latest[key]?.version !== version) return;
    const next = { ...latest };
    delete next[key];
    this.commit(next);
  }

  async flush(): Promise<void> {
    if (this.flight) { await this.flight; return this.flush(); }
    this.flight = (async () => {
      while (true) {
        const next = Object.entries(this.pending())[0];
        if (!next) { this.error = null; return; }
        const [key, entry] = next;
        const value = this.read(key);
        // Nothing to persist. Drop the marker unconditionally — a version check
        // could leave it in place and spin this loop forever.
        if (value === null) { const rest = { ...this.pending() }; delete rest[key]; this.commit(rest); continue; }
        await this.persist(key, value);
        this.settle(key, entry.version);
      }
    })();
    try { await this.flight; } catch (error) { this.error = error; throw error; } finally { this.flight = null; }
  }
}
