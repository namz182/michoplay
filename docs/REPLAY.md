# MichoPlay Replay

Replay is a permanent, offline feature in the desktop sidebar and the Home shortcuts on desktop and Android. It uses newly recorded listening history; legacy per-song play counts cannot reconstruct past listening time or dates and are not backfilled.

## Data and playback

`src-tauri/src/replay.rs` owns a separate `replay.sqlite` database beside the library index. It stores metadata snapshots in `listening_sessions` and listened-time totals per session and UTC minute in `listening_buckets`. SQLite enables WAL and foreign keys. Queries use an indexed date range; no library rescans or external analytics services are required.

The Rust player samples audible playback position independently of React every 500 ms. Pause and seek use the same native controller, and seeks rebase the accounting cursor. Time is bounded by monotonic elapsed time with a 250 ms audio-buffer tolerance; device suspension gaps over five seconds are excluded. Natural completion, manual track changes, repeat, audio focus, library removal, and explicit exit are handled in the native controller. SQLite writes run on a dedicated worker through a bounded channel. Sessions checkpoint every ten seconds, on track changes, and with acknowledgment on explicit application exit. An interrupted process can lose up to the last checkpoint. An unavailable Replay database does not prevent the app from starting or playing music.

A qualified play requires 30 seconds heard during the selected period, or the song's full duration when shorter. Unknown-duration songs require 30 seconds. Listening minutes include short and incomplete plays. Minute buckets divide listening correctly at date boundaries, even when a session spans midnight. Days, hourly patterns, and streaks use the device's local timezone. Artists with missing tags are excluded from artist counts/rankings, and genres are read from local metadata rather than inferred. Existing metadata caches are refreshed once to collect genre tags.

The response includes listening time, qualified plays, unique songs/artists, completed/skipped plays, discoveries, top tracks/artists/albums/genres, daily activity, hourly totals, and longest streak. Rankings are deterministic; genres rank by listening duration. A listening personality is a deterministic rule-based label. It does not make global fan or population comparisons.

## Experience

The same engine supports this week, month, year, all time, and inclusive custom date ranges. The page refreshes after persisted listening events and when the app returns to the foreground. Opening the story player captures an immutable snapshot so live updates cannot change an ongoing story or export.

The On Repeat action queues currently available top songs in ranking order and refreshes with the selected period. Historical rankings remain visible if a source song is no longer in the library, with an availability message when playback is attempted.

The story registry includes an introduction, listening minutes, artwork stacks, artist orbits, genre bars with morphing forms, daily heatmap, generative personality, milestone ripples, and a summary. Tracks unlock at ten plays, artists/genres at 25, habits at 50, and personality at 100. Genres additionally require available genre tags. Intro, time, and summary remain available before the first play; milestones appear after the first qualified play. The dashboard and player use current local library titles, artists, and artwork when a ranked track is still available. The full-window portrait player uses animated glow and gradients, readable long titles, local cover art, and a now-playing banner. Export actions appear only after the final story. Home shortcuts place Replay after Liked Songs and Spotify on Android.

Canvas renders the narrative and CSS/SVG render the page and controls. A pure function of snapshot, story, and elapsed time produces both preview and export frames. This avoids separate animation implementations or externally authored assets. No new runtime dependency was added.

| Moving element | Purpose | Timing |
| --- | --- | --- |
| Main story statement / counter | Lead reveal | 0–1,100 ms, quartic ease out |
| Supporting artwork stack / genre bars | Overlapping data reveal | starts at 0–230 ms, ends within 1,130 ms |
| Tunnel, orbits, morphs and ripples | Story-specific explanation and celebration | deterministic linear scene clock |
| Story progress | Position in the narrative | linear, six or seven seconds per story |
| Buttons | Pointer feedback | 150 ms, existing strong ease out family |

Navigation, export controls, data labels, and dashboard charts stay still so reading and interaction never wait for a sequence. Changing stories cancels the previous animation frame. Controls support tap, hold, horizontal swipe, arrow keys, Space, manual pause, replay, and fullscreen when the WebView supports it. Native dialogs provide focus containment and Escape handling. Reduced motion shows completed static frames and disables automatic advancement; exports honor the same preference. The replay soundtrack is decoded from bounded excerpts of indexed local files. Preview pauses the main native player while Replay is open, then resumes it only if the same track remains selected and playback has not otherwise changed.

## Saving and privacy

The player exports the full available sequence or current story as 1080 × 1920 video at a requested 30 fps, and saves a 1080 × 1920 PNG summary. Video includes actual local music by default when playable excerpts are available; the user can turn music off for a silent video. Story cues use a short excerpt with fade-in and fade-out, and the same local cover, title, and artist appear in the video. `MediaRecorder.isTypeSupported()` selects an audio-capable MP4 or WebM codec when music is included. Recording uses only the generated canvas and the selected local audio excerpts; it never captures the screen, microphone, or unrelated audio. Unsupported WebViews retain PNG export. See the [MediaRecorder documentation](https://developer.mozilla.org/en-US/docs/Web/API/MediaRecorder/isTypeSupported_static) and [canvas capture documentation](https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/captureStream).

Video renders in real time. Progress, cancellation, encoder errors, timeouts, and resource cleanup are included. Going into the background cancels an active recording with an explanation. Closing the player aborts rendering. Desktop exports use the native Save dialog. Android 10+ exports go to Downloads/MichoPlay through MediaStore; older Android versions use the system document destination picker. Android save paths still require device validation. Native export input is restricted to supported MIME types, generated filenames, and a bounded payload size.

Replay's local privacy controls can pause new Replay recording or clear the ledger after confirmation. Generation tokens invalidate queued writes so clearing cannot resurrect history. Pausing keeps previously stored data. Clearing retains music, playlists, favorites, and the separate legacy Recently Played list. The UI names the scope explicitly as Replay history. Current playback starts a fresh session after clearing or re-enabling tracking.

## Verification

Run `npm run typecheck`, `npm run test:replay`, `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`, and `cargo test --manifest-path src-tauri/Cargo.toml --lib`.

Development verification on Linux used Chromium with desktop and Android-sized viewports. The latest interaction pass covered the full-window player, readable real local track metadata/artwork, end-only export actions, pause/mute/resume, reduced-motion manual advancement, PNG download, and a 1080 × 1920 WebM with Opus audio whose decoded output had nonzero volume. The model tests cover date ranges, unlocks, local metadata selection, and soundtrack cues. Native tests cover bounded WAV excerpt decoding and the Replay ledger. Real Android background lifecycle, native save dialogs, codec support in each target WebView, and feel on physical devices remain platform acceptance checks. No production frontend build, installer, or deployment was run.
