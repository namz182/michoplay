import { readOAuthFlows } from "./oauth-flows";
import { openUrl } from "@tauri-apps/plugin-opener";
import { backendApiUrl, backendRequest, saveApiToken, type BackendUser } from "./backend";
import { credential, saveCredential } from "./credentials";
import { saveStoredData, stored } from "./storage";

function oauthCallbackUri() {
  const scheme = import.meta.env.VITE_MICHOPLAY_APP_SCHEME?.trim().replace(/:$/, "");
  if (!scheme || !/^[a-z][a-z0-9+.-]*$/i.test(scheme)) {
    throw new Error("MichoPlay’s app URL scheme is missing or invalid in the app configuration.");
  }
  return `${scheme}://auth/callback`;
}
const verifierKey = "auth-pkce-verifier";
const userKey = "auth-user";
const deviceIdKey = "backend-device-id";

function base64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function createPkcePair() {
  const random = crypto.getRandomValues(new Uint8Array(64));
  const verifier = base64Url(random);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return { verifier, challenge: base64Url(new Uint8Array(digest)) };
}

export function savedBackendUser(): BackendUser | null {
  const value = stored<unknown>(userKey, null);
  if (!value || typeof value !== "object") return null;
  const user = value as Partial<BackendUser>;
  return typeof user.id === "string" && typeof user.name === "string" && typeof user.email === "string"
    ? user as BackendUser
    : null;
}

export function saveBackendUser(user: BackendUser | null) {
  saveStoredData(userKey, JSON.stringify(user));
}

let flowWrites = Promise.resolve();
function updateFlows(update: (flows: ReturnType<typeof readOAuthFlows>) => void) {
  const write = flowWrites.catch(() => undefined).then(async () => {
    const flows = readOAuthFlows(credential(verifierKey));
    update(flows);
    await saveCredential(verifierKey, Object.keys(flows).length ? JSON.stringify(flows) : null);
  });
  flowWrites = write;
  return write;
}
export function takePkceVerifier(flowId: string | null = null): string | null {
  return readOAuthFlows(credential(verifierKey))[flowId ?? "legacy"]?.verifier ?? null;
}
export function finishPkceFlow(flowId: string | null) { return updateFlows((flows) => { delete flows[flowId ?? "legacy"]; }); }
export async function beginGoogleSignIn() {
  const { verifier, challenge } = await createPkcePair();
  const flowId = crypto.randomUUID();
  await updateFlows((flows) => { flows[flowId] = { verifier, createdAt: Date.now() }; });
  const url = new URL(backendApiUrl("/auth/google/redirect"));
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("client_state", flowId);
  url.searchParams.set("redirect_uri", oauthCallbackUri());
  await openUrl(url.href);
}

export async function exchangeGoogleCode(code: string, verifier: string, deviceName: string) {
  const response = await backendRequest<{ data: { token: string; user: BackendUser } }>("/auth/exchange", {
    method: "POST",
    auth: false,
    body: { code, code_verifier: verifier, device_name: deviceName },
  });
  await saveApiToken(response.data.token);
  saveStoredData("auth-signed-out", "false");
  saveBackendUser(response.data.user);
  return response.data.user;
}

export function backendDeviceId(userId = savedBackendUser()?.id ?? "guest") {
  const scopedKey = `${deviceIdKey}-${userId}`;
  const existing = stored<unknown>(scopedKey, null);
  if (typeof existing === "string" && /^[0-9a-f-]{36}$/i.test(existing)) return existing;
  const id = crypto.randomUUID();
  saveStoredData(scopedKey, JSON.stringify(id));
  return id;
}

export async function clearBackendSession() {
  saveStoredData("auth-signed-out", "true");
  saveBackendUser(null);
  await Promise.all([saveApiToken(null), saveCredential(verifierKey, null)]);
}

export function authCallbackFromUrl(value: string): { code: string; flowId: string | null } | null {
  try {
    const url = new URL(value);
    const scheme = import.meta.env.VITE_MICHOPLAY_APP_SCHEME?.trim().replace(/:$/, "");
    if (!scheme || url.protocol !== `${scheme}:` || url.hostname !== "auth" || url.pathname !== "/callback") return null;
    const code = url.searchParams.get("code");
    return code ? { code, flowId: url.searchParams.get("flow_id") } : null;
  } catch {
    return null;
  }
}

export function deviceNameAndPlatform(): { id: string; name: string; platform: "windows" | "macos" | "linux" | "android" | "ios" | "other" } {
  const agent = navigator.userAgent.toLocaleLowerCase();
  const platform = /android/.test(agent) ? "android"
    : /iphone|ipad|ios/.test(agent) ? "ios"
      : /windows/.test(agent) ? "windows"
        : /macintosh|mac os/.test(agent) ? "macos"
          : /linux/.test(agent) ? "linux" : "other";
  const name = platform === "android" ? "MichoPlay on Android"
    : platform === "ios" ? "MichoPlay on iOS"
      : platform === "windows" ? "MichoPlay on Windows"
        : platform === "macos" ? "MichoPlay on macOS"
          : platform === "linux" ? "MichoPlay on Linux" : "MichoPlay device";
  return { id: backendDeviceId(), name, platform };
}
