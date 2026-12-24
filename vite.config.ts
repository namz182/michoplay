import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const devHost = process.env.TAURI_DEV_HOST;

export default defineConfig(({ command, mode }) => {
  if (command === "build") {
    const env = loadEnv(mode, process.cwd(), "VITE_");
    for (const key of ["VITE_DISCOVERY_API_BASE_URL", "VITE_MICHOPLAY_API_URL", "VITE_MICHOPLAY_WEB_URL"]) {
      const value = env[key]?.trim();
      if (!value) throw new Error(`${key} is required for a release build.`);
      const url = new URL(value);
      if (url.protocol !== "https:" || url.username || url.password) throw new Error(`${key} must be an HTTPS URL without credentials.`);
    }
    if (!/^[a-z][a-z0-9+.-]*$/i.test(env.VITE_MICHOPLAY_APP_SCHEME ?? "")) throw new Error("VITE_MICHOPLAY_APP_SCHEME is required for a release build.");
  }
  return {
    plugins: [react(), tailwindcss()],
    clearScreen: false,
    server: {
      // Listen on all interfaces so Tauri's Android localhost forwarding can
      // reach Vite regardless of whether localhost resolves to IPv4 or IPv6.
      host: devHost || "0.0.0.0",
      port: 1420,
      strictPort: true,
      hmr: devHost ? { protocol: "ws", host: devHost, port: 1421 } : undefined,
      watch: {
        ignored: ["**/src-tauri/**"],
      },
    },
    envPrefix: ["VITE_", "TAURI_ENV_*"],
    build: {
      target: process.env.TAURI_ENV_PLATFORM === "windows" ? "chrome105" : "safari13",
      minify: !process.env.TAURI_ENV_DEBUG ? "esbuild" : false,
      sourcemap: Boolean(process.env.TAURI_ENV_DEBUG),
    },
  };
});
