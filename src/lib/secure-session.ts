/** Keeps secrets in memory while serializing writes to a platform credential store. */
export class SecureSession {
  private values = new Map<string, string>();
  private generations = new Map<string, number>();
  private writes = Promise.resolve();
  private persist: (key: string, value: string | null) => Promise<void>;
  constructor(persist: (key: string, value: string | null) => Promise<void>) { this.persist = persist; }
  get(key: string) { return this.values.get(key) ?? null; }
  seed(key: string, value: string) { this.values.set(key, value); }
  save(key: string, value: string | null) {
    const generation = (this.generations.get(key) ?? 0) + 1;
    this.generations.set(key, generation);
    if (!value) this.values.delete(key);
    const write = this.writes.catch(() => undefined).then(() => this.persist(key, value));
    this.writes = write;
    return write.then(() => {
      if (this.generations.get(key) !== generation) return;
      if (value) this.values.set(key, value);
      else this.values.delete(key);
    });
  }
}
