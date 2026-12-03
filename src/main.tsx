import React from "react";
import ReactDOM from "react-dom/client";
import App from "./app/App";
import { isTauri } from "@tauri-apps/api/core";
import { api } from "./lib/api";
import type { Track } from "./lib/api";
import { hydrateStoredData } from "./lib/storage";
import "./styles.css";

// Read the SQLite library alongside preferences so the first React render can
// already contain songs. Share the request with App instead of fetching twice.
let initialTracks: Track[] = [];
const cachedTracksRequest = isTauri()
  ? api.cachedTracks().catch(() => []).then((tracks) => { initialTracks = tracks; return tracks; })
  : Promise.resolve<Track[]>([]);

void hydrateStoredData().finally(() => {
  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <App initialTracks={initialTracks} cachedTracksRequest={cachedTracksRequest} />
    </React.StrictMode>,
  );
});
