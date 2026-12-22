# Glint

> **Media Companion** — Ambient player, live lyrics, and widgets for whatever's playing.

🌐 **Website:** [glintmedia.app](https://glintmedia.app) · ✨ **Live Interactive Demo:** [demo.glintmedia.app](https://demo.glintmedia.app)

A universal desktop and mobile media companion built with **Tauri v2**, **React 19**, **TypeScript**, **Tailwind CSS v4**, and **shadcn/ui** — working with Spotify, TIDAL, VLC, Windows Media Player, YouTube Music, Apple Music, browsers, and more, with built-in support for **Standalone Mini Widget**, **LAN Web Companion**, **DeskThing (v0.11+)**, **Android**, and **OBS Browser Source** overlays.

## Highlights
- **Universal OS Media Bridge & Native Volume Control:** Automatically detects whichever media app is actively playing via Windows SMTC, Linux MPRIS, or Android `MediaSessionManager` (`NotificationListenerService`) with clean app names and native system volume control (Windows WASAPI `IAudioEndpointVolume`, Linux `wpctl`/`pactl`, Android `AudioManager`). Includes an optional built-in **Spotify Soloist** manager (download directly from Spotify's servers, remember API key locally, auto-start on launch, live Up Next queue, shuffle, repeat, and compact pinned playlists/albums).
- **10 Design Themes + Smooth Color Transitions:** Switch live between **Classic Open**, **Studio Glass**, **Material You (M3)**, **Liquid Glass**, **Tactile Hardware**, **Neubrutalism**, **Neumorphism**, **Retro Hi-Fi Deck**, **Swiss Editorial**, and **Windows Fluent**, with smooth OKLCH album-art color tweening, crossfading blurred backdrops, and per-user Custom Theme overrides.
- **5 Widget Layouts (Landscape & Portrait Mobile) + Vinyl Scrubbing:** Customizable album cover shapes (`Rounded`, `Square`, `Squircle`, `Circle`, spinning `Vinyl` with grooves), widget layouts (**Classic Deck**, **Split Karaoke**, **Pill Player**, **Big Art**, **Vinyl Card** with a draggable turntable tonearm needle), dedicated **Portrait Mobile** layouts for Android & phones, and an animated **Up Next** panel.
- **Standalone Frameless Mini Glass Widget:** Opens as its own draggable, resizable, always-on-top frameless window without shrinking Glint, remembers its position and size across launches, renders live synced karaoke lyrics, and syncs all theme/shape customizations in real time with the main window.
- **10 Audio-Reactive Visualizers + Realtime Visualizer Studio Popout:** Native Rust **Windows WASAPI** and **Linux PipeWire/PulseAudio** 1024-point FFT audio capture driving **Aurora**, **Spectrum**, **Wave**, **Rings**, **Embers**, **Radial**, **Starfield**, **Neon Grid**, **Plasma Orb**, and **Custom** — with per-visualizer tuning, a 5-band **Spectrum EQ**, and a floating **Live Visualizer Studio** popout inside the Ambient player for multi-layer custom visualizers with `.glint-viz.json` **Import / Export**.
- **Synced Karaoke Lyrics & Ambient Offset Control:** Word-by-word animated lyrics via LRCLIB with volume-reactive emphasis, instrumental interludes, single-line widget karaoke, and inline `−0.2s` / `+0.2s` timing adjustment directly in the Ambient player.
- **Local Listening Stats & Graphs:** 100% local analytics featuring 6 KPIs (listening time, plays, unique artists, day streak, average track length, peak hour), a **14-Day Listening Trend** area graph, **Day-of-Week** & **24-Hour** charts, Top Tracks, Top Artists, and Recently Played history.
- **LAN Web Companion, DeskThing v0.11+ & OBS Studio:** Built-in LAN server on port `4190` serving a locked Ambient Web Companion at `/`, the compiled DeskThing plugin at `/deskthing/` (plus `glint-deskthing.zip`), and transparent OBS Browser Source overlays at `/obs` (8 layouts, 8 themes, 4 fonts, crisp zoom scaling).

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

- **Multi-Platform App Releases:** Automated via [`.github/workflows/release.yml`](.github/workflows/release.yml) on any `v*` tag — builds **Windows**, **Linux**, **macOS**, **Android APK**, **`glint-deskthing.zip`**, and signed Tauri updater `latest.json` in parallel (tags containing `-`, e.g. `v0.1.0-dev.2`, publish as GitHub prereleases).
- **Website & Interactive Web Demo:** Deployed to `glintmedia.app` and `demo.glintmedia.app` via Cloudflare Workers ([`wrangler.toml`](wrangler.toml), [`worker/index.ts`](worker/index.ts), [`.github/workflows/deploy-site.yml`](.github/workflows/deploy-site.yml)).

## Scripts
- `bun run dev` — Vite browser preview (`http://localhost:1420`; supports `?demo=1`, `?mode=deskthing`, `?mode=obs`, `?mode=mini`)
- `bun run build` — TypeScript check + production frontend bundle
- `bun run build:demo` / `bun run preview:demo` — Build or preview the standalone interactive Web Demo (`dist-demo/`)
- `bun run build:site` / `bun run deploy:site` — Assemble `dist-site/` and deploy `glintmedia.app` + `demo.glintmedia.app` to Cloudflare Workers
- `bun test` — Run unit tests (`tests/glint.test.ts`)
- `bun run tauri dev` / `bun run tauri build` — Launch or build the native Tauri v2 desktop app
- `bun run tauri android dev` / `bun run tauri android build --apk` — Run or build standalone Glint for Android
- `bun run build:deskthing` — Build and package standalone `glint-deskthing.zip` for DeskThing Server v0.11+

## Architecture & Rules
- **100% Spotify-ToS-compliant:** Official Soloist local WebSocket, OS SMTC/MPRIS/Android `MediaSessionManager`, LRCLIB, and public Spotify oEmbed only (no `librespot`, no `spclient`).
- **SHA-256 Git Repository:** Initialized with `--object-format=sha256`.
