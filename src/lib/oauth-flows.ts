export type OAuthFlow = { verifier: string; createdAt: number };
export function readOAuthFlows(serialized: string | null, now = Date.now()): Record<string, OAuthFlow> {
  if (!serialized) return {};
  try {
    const value: unknown = JSON.parse(serialized);
    if (!value || typeof value !== "object") return {};
    return Object.fromEntries(Object.entries(value).filter(([id, flow]) => /^[a-zA-Z0-9-]{1,64}$/.test(id) && flow && typeof flow === "object" && typeof flow.verifier === "string" && typeof flow.createdAt === "number" && now - flow.createdAt < 25 * 60_000));
  } catch { return /^[A-Za-z0-9_-]{43,128}$/.test(serialized) ? { legacy: { verifier: serialized, createdAt: now } } : {}; }
}
