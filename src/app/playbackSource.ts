import type { Page } from "./types";

export type CollectionUsage = Record<string, { plays: number; lastPlayedAt: number }>;

export const sourceId = (kind: string, key = "") => JSON.stringify([kind, key]);

export function pageSourceId(page: Page): string {
  if (page.detail) return sourceId(page.detail.kind, page.detail.key);
  if (page.section === "Favorites") return sourceId("favorites");
  if (page.section === "Recently Played") return sourceId("recent");
  if (page.section === "Replay") return sourceId("replay");
  return sourceId("songs");
}

export function readCollectionUsage(value: unknown): CollectionUsage {
  const usage: CollectionUsage = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return usage;
  for (const [id, item] of Object.entries(value)) {
    if (item && typeof item === "object" && Number.isSafeInteger(item.plays) &&
        item.plays >= 0 && Number.isFinite(item.lastPlayedAt) && item.lastPlayedAt >= 0) {
      usage[id] = { plays: item.plays, lastPlayedAt: item.lastPlayedAt };
    }
  }
  return usage;
}

export function compareCollectionUsage(usage: CollectionUsage, left: string, right: string): number {
  return (usage[right]?.plays ?? 0) - (usage[left]?.plays ?? 0) ||
    (usage[right]?.lastPlayedAt ?? 0) - (usage[left]?.lastPlayedAt ?? 0);
}
