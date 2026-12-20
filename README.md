# Glint

A Spotify-ToS-compliant desktop music player and companion built with **Tauri v2**, **React 19**, **TypeScript**, **Tailwind CSS v4**, and **shadcn/ui** — designed for desktop, **Spotify Car Thing (DeskThing)**, and **OBS Browser Source** widgets with **zero Spotify Web API rate limits**.

## Highlights
- **Spotify Soloist + Native OS Media Bridge:** Connects to Spotify's official local Soloist WebSocket (`ws://127.0.0.1:9090`) for instant play/pause, seek, volume, shuffle, repeat, live Up Next queue management, and 1-click pinned playlists/albums — falling back automatically to Windows SMTC / Linux MPRIS.
- **Studio Glass & Material You (M3) Themes:** Dynamic OKLCH album-art colors, morphing Theme panel on the player bar & Ambient view, customizable album cover shapes (`Rounded`, `Square`, `Squircle`, `Circle`, spinning `Vinyl`), widget layouts (`Split Karaoke`, `Pill Player`, `Big Art`, `Vinyl Card`), and animation presets.
- **Synced Karaoke Lyrics:** Word-by-word animated lyrics via LRCLIB with volume-reactive active cursor emphasis, instrumental interludes, and single-line widget karaoke.
- **Standalone DeskThing App (`deskthing-app/`):** Builds into `glint-deskthing.zip` for Spotify Car Thing (`800×480`) and mobile/tablet DeskThing screens, with native DeskThing audio source integration (`isAudioSource: true`) and PC-side Soloist/LRCLIB caching.
- **OBS Studio Widgets:** Local HTTP server on `127.0.0.1:4190` serving transparent Browser Source overlays (`/obs`, `/deskthing`, `/api/state`).
- **Opt-In System Audio Visualizer:** Generic desktop audio loopback FFT visualizer driving live beat-reactive EQ bars and ambient bass pulses locally in memory.

## Quick Start (Windows)
```powershell
bun install
bun install --cwd deskthing-app
bun run tauri dev
```

### Start Spotify Soloist Locally
```powershell
.\soloist.exe --device-name "Glint" --api-key "YOUR_SOLOIST_API_KEY" --ws 127.0.0.1:9090
```
Pair once by selecting **Glint** in the official Spotify app's Device Picker.

## Scripts
- `bun run dev` — Vite browser preview (`http://127.0.0.1:1420`; auto-enters DeskThing mode at `800×480`, or use `?mode=deskthing` / `?mode=obs`)
- `bun run build` — TypeScript check + production frontend bundle
- `bun test` — Run unit tests (`tests/glint.test.ts`)
- `bun run tauri dev` — Launch native Tauri v2 desktop app + local port `4190` server
- `bun run build:deskthing` — Build and package standalone `glint-deskthing.zip` for DeskThing Server

## Architecture & Rules
- **100% Spotify-ToS-compliant:** Official Soloist local WebSocket, OS SMTC/MPRIS, LRCLIB, and public Spotify oEmbed only (no `librespot`, no `spclient`).
- **SHA-256 Git Repository:** Initialized with `--object-format=sha256`.
