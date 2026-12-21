# Glint

> **Media Companion** — Ambient player, live lyrics, and widgets for whatever's playing.

A universal desktop media companion built with **Tauri v2**, **React 19**, **TypeScript**, **Tailwind CSS v4**, and **shadcn/ui** — working with Spotify, TIDAL, VLC, Windows Media Player, Apple Music, browsers, and more, with built-in support for **LAN Web Companion**, **DeskThing (v0.11+)**, **Android**, and **OBS Browser Source** overlays.

## Highlights
- **Universal OS Media Bridge + Optional Spotify Soloist Manager:** Automatically detects whichever media app is actively playing via Windows SMTC / Linux MPRIS (Spotify, TIDAL, VLC, Windows Media Player, Apple Music, Chrome, Edge, Firefox, and more) with clean app names. Includes an optional built-in **Spotify Soloist** manager (download directly from Spotify's servers, remember API key locally, auto-start on launch, live Up Next queue, volume, shuffle, repeat, and compact pinned playlists/albums).
- **10 Design Themes + Custom Theme Studio:** Switch live between **Classic Open**, **Studio Glass**, **Material You (M3)**, **Liquid Glass**, **Tactile Hardware**, **Neubrutalism**, **Neumorphism**, **Retro Hi-Fi Deck**, **Swiss Editorial**, and **Windows Fluent**, plus dynamic OKLCH album-art colors and per-user Custom Theme overrides.
- **5 Widget Layouts & Interactive Vinyl Card:** Customizable album cover shapes (`Rounded`, `Square`, `Squircle`, `Circle`, spinning `Vinyl` with grooves), widget layouts (**Classic Deck**, **Split Karaoke**, **Pill Player**, **Big Art**, **Vinyl Card** with a draggable turntable tonearm needle that scrubs the track), and an animated docked **Up Next** panel.
- **10 Audio-Reactive Visualizers + Custom Visualizer Studio:** Native Rust **Windows WASAPI** and **Linux PipeWire/PulseAudio** 1024-point FFT audio capture (with browser fallback on macOS) driving **Aurora**, **Spectrum**, **Wave**, **Rings**, **Embers**, **Radial**, **Starfield**, **Neon Grid**, **Plasma Orb**, and **Custom** — with per-visualizer tuning (`Speed`, `Intensity`, `Density`, `Glow`, `Stroke`, color modes), a 5-band **Spectrum EQ**, and a multi-layer **Custom Visualizer Studio** with `.glint-viz.json` **Import / Export**.
- **Synced Karaoke Lyrics & Ambient Offset Control:** Word-by-word animated lyrics via LRCLIB with volume-reactive emphasis, instrumental interludes, single-line widget karaoke, and inline `−0.2s` / `+0.2s` timing adjustment directly in the Ambient player.
- **Local Listening Stats & Graphs:** 100% local analytics featuring KPI cards (listening time, plays, unique artists, day streak, average track length, peak hour), a **14-Day Listening Trend** area graph, **Day-of-Week** & **24-Hour** charts, Top Tracks, Top Artists, and Recently Played history.
- **LAN Web Companion & Standalone DeskThing v0.11+ App (`deskthing-app/`):** Built-in LAN server on port `4190` serving a locked Ambient Web Companion at `/`, the exact compiled DeskThing plugin at `/deskthing/` (all 10 themes, 5 layouts, edge-to-edge layout with pull-down/swipe controls and native DeskThing volume integration), and `glint-deskthing.zip` for DeskThing Server v0.11+.
- **OBS Studio Widget Studio:** Local transparent Browser Source server on `http://<LAN_IP>:4190/obs` with 8 layouts (`Glass Pill`, `Material Card`, `Spinning Vinyl`, `Compact Badge`, `Karaoke Lyrics`, `Stream Ticker`, `Album Poster`, `Minimal Text`), 8 themes, 4 fonts, entrance animations, crisp scaling, and live scene previews.

## Quick Start (Windows)
```powershell
bun install
bun install --cwd deskthing-app
bun run tauri dev
```

## Building & Releases
Create production Windows installers (NSIS `.exe` and MSI) in `src-tauri/target/release/bundle/`:
```powershell
bun run tauri build
```

Multi-platform releases (**Windows**, **Linux**, **macOS**, **Android APK**, **`glint-deskthing.zip`**, and signed Tauri updater `latest.json`) are automated via [`.github/workflows/release.yml`](.github/workflows/release.yml) whenever a `v*` tag is pushed (tags with `-`, e.g. `v0.1.0-dev.1`, publish as GitHub prereleases).

## Scripts
- `bun run dev` — Vite browser preview (`http://localhost:1420`; supports `?mode=deskthing` and `?mode=obs`)
- `bun run build` — TypeScript check + production frontend bundle
- `bun test` — Run unit tests (`tests/glint.test.ts`)
- `bun run tauri dev` — Launch native Tauri v2 desktop app + LAN server on port `4190`
- `bun run tauri build` — Build production desktop app & installers
- `bun run tauri android dev` / `bun run tauri android build --apk` — Run or build Glint for Android
- `bun run build:deskthing` — Build and package standalone `glint-deskthing.zip` for DeskThing Server v0.11+

## Architecture & Rules
- **100% Spotify-ToS-compliant:** Official Soloist local WebSocket, OS SMTC/MPRIS, LRCLIB, and public Spotify oEmbed only (no `librespot`, no `spclient`).
- **SHA-256 Git Repository:** Initialized with `--object-format=sha256`.
