import { isTauri } from "@tauri-apps/api/core";
import { api, invoke } from "./api";
import { stored } from "./storage";
import { SecureSession } from "./secure-session";

const secrets = new SecureSession((key, value) => isTauri() ? invoke<void>("credential_save", { key, value }) : Promise.resolve());
const keys = ["api-token", "auth-pkce-verifier"] as const;
export type CredentialKey = typeof keys[number];

export function credential(key: CredentialKey): string | null {
  return secrets.get(key) ?? null;
}

export function saveCredential(key: CredentialKey, value: string | null): Promise<void> {
  return secrets.save(key, value);
}

/** Import old credentials once, then remove their plaintext preference copies. */
export async function hydrateCredentials() {
  for (const key of keys) {
    const legacy = localStorage.getItem(`michoplay-${key}`);
    try {
      if (isTauri()) {
        if (key === "api-token" && stored("auth-signed-out", false)) {
          await secrets.save(key, null);
          continue;
        }
        const saved = await invoke<string | null>("credential_load", { key });
        if (saved) secrets.seed(key, saved);
        else if (legacy) {
          const parsed: unknown = JSON.parse(legacy);
          if (typeof parsed === "string" && parsed) await saveCredential(key, parsed);
        }
      }
    } catch {
      await secrets.save(key, null).catch(() => undefined);
    } finally {
      localStorage.removeItem(`michoplay-${key}`);
      if (isTauri()) await api.appDataSave(key, "null").catch(() => undefined);
    }
  }
}
