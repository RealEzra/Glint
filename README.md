# Glint

> **Media Companion** — Ambient player, live lyrics, and widgets for whatever's playing.

A universal desktop media companion built with **Tauri v2**, **React 19**, **TypeScript**, **Tailwind CSS v4**, and **shadcn/ui** — working with Spotify, TIDAL, VLC, Windows Media Player, browsers, and more, with built-in support for **DeskThing (v0.11+)**, **Android**, and **OBS Browser Source** overlays.

## Highlights
- **Spotify Soloist + Native OS Media Bridge:** Connects to Spotify's official local Soloist WebSocket (`ws://127.0.0.1:9090`) for instant play/pause, seek, volume, shuffle, repeat, live Up Next queue management, and pinned playlists/albums — falling back automatically to Windows SMTC / Linux MPRIS.
- **9 Design Themes + Custom Theme Studio:** Switch live between **Studio Glass**, **Material You (M3)**, **Liquid Glass**, **Tactile Hardware**, **Neubrutalism**, **Neumorphism**, **Retro Hi-Fi Deck**, **Swiss Editorial**, and **Windows Fluent**, plus dynamic OKLCH album-art colors and per-user Custom Theme overrides (accent, surface tint, corner radius, opacity, border width).
- **Interactive Vinyl Card & Widget Layouts:** Customizable album cover shapes (`Rounded`, `Square`, `Squircle`, `Circle`, spinning `Vinyl` with grooves), widget layouts (`Split Karaoke`, `Pill Player`, `Big Art`, `Vinyl Card` with a draggable turntable tonearm needle that scrubs the track), animated docked **Up Next** panel, and animation presets.
- **Native Desktop Audio Loopback & Background Visualizers:** Native Rust **Windows WASAPI** and **Linux PipeWire/PulseAudio** 1024-point FFT audio capture (with browser fallback on macOS) driving 5 low-GPU audio-reactive background visualizers (**Aurora**, **Spectrum**, **Wave**, **Rings**, **Embers**) and a customizable **Background Spectrum EQ** (5 bar styles, 16–64 bars, mirrored symmetry, peak-hold caps, and 5-band frequency shaping).
- **Synced Karaoke Lyrics:** Word-by-word animated lyrics via LRCLIB with volume-reactive emphasis, instrumental interludes, and single-line widget karaoke.
- **Standalone DeskThing v0.11+ App (`deskthing-app/`):** Packages into `glint-deskthing.zip` for Spotify Car Thing (`800×480`) with `tags: ["audiosource"]`, all 9 themes, mappable hardware actions, primary Spotify Soloist sync, and automatic fallback to Glint Desktop's local server (`127.0.0.1:4190`).
- **Revamped OBS Studio Widget Studio:** Local transparent Browser Source server on `127.0.0.1:4190/obs` with 8 layouts (`Glass Pill`, `Material Card`, `Spinning Vinyl`, `Compact Badge`, `Karaoke Lyrics`, `Stream Ticker`, `Album Poster`, `Minimal Text`), 8 surface themes, 4 fonts, entrance animations, scale/opacity/radius sliders, timestamps, cover flip, and live scene backdrop previews.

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

## Building for Windows
Create a production Windows installer (NSIS `.exe` and MSI) in `src-tauri/target/release/bundle/`:
```powershell
bun run tauri build
```
*(If you aren't signing updater artifacts locally, pass `--no-bundle` or build only the installers with `bun run tauri build --bundles nsis,msi`.)*

## Scripts
- `bun run dev` — Vite browser preview (`http://127.0.0.1:1420`; auto-enters DeskThing mode at `800×480`, or use `?mode=deskthing` / `?mode=obs`)
- `bun run build` — TypeScript check + production frontend bundle
- `bun test` — Run unit tests (`tests/glint.test.ts`)
- `bun run tauri dev` — Launch native Tauri v2 desktop app + local port `4190` server
- `bun run tauri build` — Build production desktop app & installers
- `bun run tauri android dev` — Launch Glint in an Android emulator or connected device
- `bun run build:deskthing` — Build and package standalone `glint-deskthing.zip` for DeskThing Server v0.11+

## Architecture & Rules
- **100% Spotify-ToS-compliant:** Official Soloist local WebSocket, OS SMTC/MPRIS, LRCLIB, and public Spotify oEmbed only (no `librespot`, no `spclient`).
- **SHA-256 Git Repository:** Initialized with `--object-format=sha256`.
