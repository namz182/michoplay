import { openUrl } from "@tauri-apps/plugin-opener";
import { backendApiUrl, backendRequest, saveApiToken, type BackendUser } from "./backend";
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

export function takePkceVerifier(): string | null {
  const value = stored<unknown>(verifierKey, null);
  saveStoredData(verifierKey, "null");
  return typeof value === "string" ? value : null;
}

export async function beginGoogleSignIn() {
  const { verifier, challenge } = await createPkcePair();
  saveStoredData(verifierKey, JSON.stringify(verifier));
  const url = new URL(backendApiUrl("/auth/google/redirect"));
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("redirect_uri", oauthCallbackUri());
  await openUrl(url.href);
}

export async function exchangeGoogleCode(code: string, verifier: string, deviceName: string) {
  const response = await backendRequest<{ data: { token: string; user: BackendUser } }>("/auth/exchange", {
    method: "POST",
    auth: false,
    body: { code, code_verifier: verifier, device_name: deviceName },
  });
  saveApiToken(response.data.token);
  saveBackendUser(response.data.user);
  return response.data.user;
}

export function backendDeviceId() {
  const existing = stored<unknown>(deviceIdKey, null);
  if (typeof existing === "string" && /^[0-9a-f-]{36}$/i.test(existing)) return existing;
  const id = crypto.randomUUID();
  saveStoredData(deviceIdKey, JSON.stringify(id));
  return id;
}

export function clearBackendSession() {
  saveApiToken(null);
  saveBackendUser(null);
  saveStoredData(verifierKey, "null");
}

export function authCallbackFromUrl(value: string): string | null {
  try {
    const url = new URL(value);
    const scheme = import.meta.env.VITE_MICHOPLAY_APP_SCHEME?.trim().replace(/:$/, "");
    if (!scheme || url.protocol !== `${scheme}:` || url.hostname !== "auth" || url.pathname !== "/callback") return null;
    return url.searchParams.get("code");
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
