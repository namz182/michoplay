import { readFileSync, writeFileSync } from "node:fs";

// The checked-in template contains public app addresses, never credentials.
const defaults = Object.fromEntries(readFileSync(new URL("../.env.example", import.meta.url), "utf8")
  .split(/\r?\n/).flatMap((line) => {
    const match = line.match(/^(VITE_[A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (!match) return [];
    return [[match[1], match[2].replace(/^["']|["']$/g, "")]];
  }));
const keys = ["VITE_DISCOVERY_API_BASE_URL", "VITE_MICHOPLAY_API_URL", "VITE_MICHOPLAY_WEB_URL", "VITE_MICHOPLAY_APP_SCHEME"];
const values = keys.map((key) => {
  const value = process.env[key]?.trim() || defaults[key];
  if (!value) throw new Error(`${key} is missing from release configuration.`);
  return `${key}=${JSON.stringify(value)}`;
});
writeFileSync(new URL("../.env.production", import.meta.url), `${values.join("\n")}\n`, { mode: 0o600 });
