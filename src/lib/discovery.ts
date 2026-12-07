import { isTauri } from "@tauri-apps/api/core";
import { fetch as nativeFetch } from "@tauri-apps/plugin-http";
import { discoveryError, parseArtistSuggestions, parseDiscoveryResults } from "./discovery-contract";
import type { ArtistSuggestion, Exploration } from "./discovery-contract";

// Shared by global search and detail pages so opening a result need not repeat the request.
const resultsCache = new Map<string, { data: unknown; expires: number }>();
const CACHE_LIMIT = 40;

async function request<T>(path: string, params: Record<string, string>, signal: AbortSignal, parse: (value: unknown) => T): Promise<T> {
  const configured = import.meta.env.VITE_DISCOVERY_API_BASE_URL?.trim();
  if (!configured) throw new Error("Discovery has not been configured for this build.");
  let url: URL;
  try {
    url = new URL(configured.replace(/\/$/, "") + path);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if ((url.protocol !== "https:" && !(import.meta.env.DEV && local && url.protocol === "http:")) || url.username || url.password) throw new Error();
    url.search = new URLSearchParams(params).toString();
  } catch { throw new Error("The Discovery address is invalid. Check the app configuration."); }
  if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
  const cached = resultsCache.get(url.href);
  if (cached && cached.expires > Date.now()) return parse(cached.data);
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
  signal.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => controller.abort(), 50_000);
  try {
    const response = await (isTauri() ? nativeFetch : window.fetch.bind(window))(url.href, {
      method: "GET", headers: { Accept: "application/json" }, signal: controller.signal,
    });
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const code = body && typeof body === "object" && "error" in body
        && body.error && typeof body.error === "object" && "code" in body.error ? body.error.code : null;
      throw new Error(discoveryError(response.status, code, response.headers.get("retry-after")));
    }
    const data = parse(body);
    if (!signal.aborted) {
      resultsCache.delete(url.href);
      resultsCache.set(url.href, { data: body, expires: Date.now() + 120_000 });
      while (resultsCache.size > CACHE_LIMIT) resultsCache.delete(resultsCache.keys().next().value!);
    }
    return data;
  } catch (error) {
    if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
    if (controller.signal.aborted) throw new Error("Discovery took too long to respond. Try again.");
    if (error instanceof TypeError) throw new Error("Could not connect to Discovery. Check your connection and try again.");
    // Errors produced by our response parser/status mapper are safe display messages.
    if (error instanceof Error && /^(Discovery|This song|Check your|Radio)/.test(error.message)) throw error;
    throw new Error("Could not connect to Discovery. Check your connection and try again.");
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}

export const discovery = {
  search: (q: string, genre: string, signal: AbortSignal) => request("/discover", { q, ...(genre ? { genre } : {}), limit: "50" }, signal, parseDiscoveryResults),
  relatedArtists: (artist: string, signal: AbortSignal, limit = 8) => request<ArtistSuggestion[]>("/artists/related", { q: artist, limit: String(Math.max(1, Math.min(20, limit))) }, signal, parseArtistSuggestions),
  explore: (kind: Exploration, id: string, signal: AbortSignal) => {
    if (!/^[A-Za-z0-9]{22}$/.test(id)) return Promise.reject(new Error("Search for this song again to explore it."));
    return request(`/explore/${kind}/${id}`, { limit: "50" }, signal, parseDiscoveryResults);
  },
};
