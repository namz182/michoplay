import React from "react";
import ReactDOM from "react-dom/client";
import App from "./app/App";
import { isTauri } from "@tauri-apps/api/core";
import { api } from "./lib/api";
import type { Track } from "./lib/api";
import { apiToken } from "./lib/backend";
import { savedBackendUser, saveBackendUser } from "./lib/auth";
import { hydrateStoredData, stored, saveStoredData } from "./lib/storage";
import { hydrateCredentials } from "./lib/credentials";
import "./styles.css";

// Read the SQLite library alongside preferences so the first React render can
// already contain songs. Share the request with App instead of fetching twice.
let initialTracks: Track[] = [];
const cachedTracksRequest = isTauri()
  ? api.cachedTracks().catch(() => []).then((tracks) => { initialTracks = tracks; return tracks; })
  : Promise.resolve<Track[]>([]);

void hydrateStoredData().then(hydrateCredentials).finally(() => {
  const previous = savedBackendUser();
  if (previous && !apiToken()) {
    const defaults = { playlists: [], favorites: [], listeningHistory: [], cloudFavoriteIds: {}, cloudPlaylistSync: {} };
    const library = { playlists: stored("playlists", []), favorites: stored("favorites", []), listeningHistory: stored("listening-history", []), cloudFavoriteIds: stored("cloud-favorite-ids", {}), cloudPlaylistSync: stored("cloud-playlist-sync", {}) };
    saveStoredData(`account-library-${previous.id}`, JSON.stringify(library));
    const guest = stored("account-library-guest", defaults);
    for (const [key, value] of Object.entries({ playlists: guest.playlists, favorites: guest.favorites, "listening-history": guest.listeningHistory, "cloud-favorites": [], "cloud-playlists": [], "cloud-favorite-ids": {}, "cloud-playlist-sync": {} })) saveStoredData(key, JSON.stringify(value));
    saveBackendUser(null);
  }
  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <App initialTracks={initialTracks} cachedTracksRequest={cachedTracksRequest} />
    </React.StrictMode>,
  );
});
