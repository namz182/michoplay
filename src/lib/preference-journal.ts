type LocalStore = Pick<Storage, "getItem" | "setItem">;
type PendingWrite = { version: string; value: string };
const journalKey = "michoplay-pending-writes";

/** Write-ahead journal: an older SQLite snapshot must never overwrite pending edits. */
export class PreferenceJournal {
  private local: LocalStore;
  private persist: (key: string, value: string) => Promise<void>;
  private flight: Promise<void> | null = null;
  private error: unknown = null;
  constructor(local: LocalStore, persist: (key: string, value: string) => Promise<void>) { this.local = local; this.persist = persist; }
  private pending(): Record<string, PendingWrite> {
    try { return JSON.parse(this.local.getItem(journalKey) ?? "{}"); } catch { throw new Error("Saved changes need recovery. Please restart MichoPlay."); }
  }
  read(key: string) { return this.pending()[key]?.value ?? this.local.getItem(`michoplay-${key}`); }
  write(key: string, value: string) {
    const pending = this.pending();
    pending[key] = { version: crypto.randomUUID(), value };
    this.local.setItem(journalKey, JSON.stringify(pending));
    this.local.setItem(`michoplay-${key}`, value);
  }
  hydrate(saved: Record<string, string>) {
    const pending = this.pending();
    for (const [key, value] of Object.entries(saved)) if (!pending[key]) this.local.setItem(`michoplay-${key}`, value);
    for (const [key, entry] of Object.entries(pending)) this.local.setItem(`michoplay-${key}`, entry.value);
  }
  status() { return { pending: Object.keys(this.pending()).length, error: this.error }; }
  async flush(): Promise<void> {
    if (this.flight) { await this.flight; return this.flush(); }
    this.flight = (async () => {
      while (true) {
        const next = Object.entries(this.pending())[0];
        if (!next) { this.error = null; return; }
        const [key, entry] = next;
        await this.persist(key, entry.value);
        const latest = this.pending();
        if (latest[key]?.version === entry.version) {
          delete latest[key];
          this.local.setItem(journalKey, JSON.stringify(latest));
        }
      }
    })();
    try { await this.flight; } catch (error) { this.error = error; throw error; } finally { this.flight = null; }
  }
}
