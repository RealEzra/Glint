<div align="center">

<img src="src-tauri/icons/128x128.png" alt="Glint icon" width="96" />

# Glint

**An ambient player, live lyrics, and widgets for whatever's playing.**

[Website](https://glintmedia.app) · [Live demo](https://demo.glintmedia.app) · [Download](https://github.com/RealEzra/Glint/releases)

</div>

Glint is a media player for your own music and everything else you listen to. Play files from your library, or let Glint pick up what's playing in Spotify, TIDAL, VLC, YouTube Music, your browser, and other apps. Either way you get synced lyrics, audio-reactive visuals, a floating mini widget, and overlays for OBS and DeskThing.

> [!NOTE]
> Glint is in early development, and some builds may not work as expected. See [platform support](#platform-support) for what works where.

## Features

- **Ambient player:** 10 design themes, 5 layouts, and colors that shift smoothly with the album art. Covers can spin as vinyl, with a tonearm you drag to scrub.
- **Synced lyrics:** animated karaoke lyrics from [LRCLIB](https://lrclib.net), with timing adjustment for tracks that are slightly off. Your own `.lrc` files work too, and you can swap, edit, or retime the lyrics of any song.
- **Music library:** browse, search, and play your own music on desktop and Android, with favorites, playlists, smart playlists that fill themselves, a queue, shuffle, and repeat. Plays MP3, M4A, FLAC, OGG, Opus, and WAV files.
- **Mini widget:** a see-through player that floats over your other windows, as a thin bar, a card, or a large view with lyrics. It snaps to screen edges, and mouse clicks can pass through it.
- **Visualizers:** 9 built-in effects driven by your system audio and its beat, plus a studio for building, importing, and exporting your own.
- **Listening stats:** play counts, trends, top tracks, and top artists, all stored on your device. Turn any year into cards you can save or share as pictures.
- **Stats for nerds:** audio quality, BPM, key, and credits from your music files, and a frame rate counter for the visualizers. If you allow it, BPM and key can also come from [GetSongBPM](https://getsongbpm.com), and credits from [MusicBrainz](https://musicbrainz.org). Without a BPM from either, Glint estimates one from the sound while visualizers listen to it. Turn it on in **Settings > System**.
- **Scrobbling (optional):** send what you play to [ListenBrainz](https://listenbrainz.org), with a queue for when you're offline.
- **Discord status (optional, desktop only):** the current song on your Discord profile, gone when you pause.
- **Backup and restore:** settings, playlists, notes, and listening history in one file you can move between devices. Restoring adds to what you have and deletes nothing.
- **OBS overlays:** transparent now-playing and lyrics widgets in 8 layouts and 8 themes.
- **Other screens:** open Glint from a phone or tablet on your network, or run it on a Spotify Car Thing through DeskThing.
- **Spotify Soloist (optional, desktop only):** adds an Up Next queue you can edit, shuffle, repeat, and pinned playlists and albums.

## Install

Download the latest build from [Releases](https://github.com/RealEzra/Glint/releases).

| Platform | File |
| --- | --- |
| Windows (x64) | `*_x64-setup.exe` or `.msi` |
| Linux (x64) | `.AppImage`, `.deb`, or `.rpm` |
| macOS | `*_aarch64.dmg` (Apple silicon) or `*_x64.dmg` (Intel) |
| Android 7.0+ | `glint-android.apk` |
| DeskThing 0.11+ | `glint-deskthing.zip` |

Then start playing something in any supported app, and Glint picks it up.

**Linux** needs `playerctl` to detect and control media. Volume control uses `wpctl` or `pactl`, and visualizers use `parec` or `pw-record`.

**macOS** warns you the first time you open Glint, because these builds aren't notarized by Apple. Drag Glint to Applications and open it once, then choose **Open Anyway** in **System Settings > Privacy & Security**. If macOS says Glint is damaged, run `xattr -dr com.apple.quarantine /Applications/Glint.app` in Terminal.

**Android** needs notification access to read playback from other apps, and Glint prompts you for it. [Shizuku](https://shizuku.rikka.app) is optional. With it, Glint can allow all its permissions in one tap and set the volume of each app (Android 13 or later).

To use a phone as a music display, turn on dock mode in **Settings > System**. It can open when the phone starts charging, stay in landscape, and turn on Do Not Disturb.

The **Library** on Android needs access to music and audio, and Glint asks when you open it. Your music keeps playing with the screen off, with lock screen and headset controls.

Visualizers on Android need the microphone permission, because Android requires it to read playing audio. Glint asks only when you turn them on and never uses the microphone. Some phones block this feature.

### Platform support

| | Windows | Linux | macOS | Android |
| --- | :---: | :---: | :---: | :---: |
| Detect and control other apps | ✅ | ✅ | ❌ | ✅ |
| System volume control | ✅ | ✅ | ❌ | ✅ |
| Audio-reactive visualizers | ✅ | ✅ | ❌ | ✅ |
| Music library and local files | ✅ | ✅ | ✅ | ✅ |

On macOS, Glint can't yet read playback from other apps. Which local formats play depends on your system's web engine, especially on Linux. Planned work is tracked in [TODO.md](TODO.md).

## Using Glint

### Keyboard shortcuts (desktop)

These work while you use other apps. Change them or turn them off in **Settings → System**.

| Shortcut | Action |
| --- | --- |
| `Ctrl+Alt+P` | Play or pause |
| `Ctrl+Alt+→` | Next song |
| `Ctrl+Alt+←` | Previous song |
| `Ctrl+Alt+G` | Open or close the mini widget |
| `Ctrl+Alt+K` | Let clicks pass through the mini widget, or stop |

### Start with the computer and close to the tray (desktop)

Both are off at first. Turn them on in **Settings > System**.

- **Start with the computer** opens Glint when you sign in.
- **Close to the tray** hides the window when you close it. Local music, the mini widget, overlays, and other screens keep working. Click the tray icon or open Glint again to bring the window back. To quit, choose **Quit Glint** in the tray icon's menu.

### Library

Open **Library** and choose **Add folder**. Glint remembers your folders and checks them for changes each time it opens. To pick up new files sooner, choose **Manage**, then **Rescan**. On Android, the Library lists all the music on your phone, except clips under 30 seconds. You can show those too under **Manage**.

Use the **•••** menu on a song, album, or artist to play it next, add it to the queue, or add it to a playlist. Glint never changes or deletes your music files, and playlists stay on the device where you made them.

### Smart playlists

In **Library > Playlists**, choose **New smart playlist**. Start with a ready-made one, such as **Most played** or **Never played**, or set your own rules for artist, genre, year, plays, and when songs were added. The list updates as you play and add music. Plays come from your listening history, so they count from when you started using Glint.

To keep a list as it is now, open its **•••** menu and add the songs to a normal playlist.

### Playlists from other players

In **Library > Playlists**, choose **Import** to open `.m3u` and `.m3u8` files from players such as VLC or foobar2000. Glint finds the songs in your library, even if the files are in another folder or came from another computer, and lists any it can't find. To use a playlist somewhere else, open it and choose **Export**.

### Equalizer and playback speed

Both are in **Settings > Player** and work for songs Glint plays itself, not for music from other apps. The equalizer has 10 bands and some presets. When you raise a band, Glint turns the whole song down a little so it can't distort. Speed goes from half to double and keeps the pitch. While a song plays, you can also change it from the player's **•••** menu.

### Gapless playback and crossfade

Songs from your library follow each other without a pause. On desktop, you can also fade them into each other for up to 12 seconds with **Blend songs together** in **Settings > Player**. Songs that follow each other on an album don't fade, since many albums are made to flow on their own. Skipping to another song always changes right away.

### Even volume between songs

Some songs are mastered louder than others. In **Settings > Player**, set **Even out volume** to **By song**, or to **By album** to keep the quiet songs on an album quieter. Glint uses the ReplayGain values that programs such as foobar2000 or MusicBrainz Picard save in music files, and never changes the files. Songs without a value are turned down a little to match the rest. Glint doesn't raise quiet songs past full volume, so on Android, where you set the volume on the phone itself, songs are only turned down.

### Your own lyrics

Glint looks for lyrics with your music before it asks LRCLIB. Put a `.lrc` file with the same name next to the song, such as `Song.flac` and `Song.lrc`, or save lyrics inside the music file. Synced lyrics in MP3 tags (SYLT) work too. If only LRCLIB has synced lyrics, Glint shows those.

The Android app does the same for songs in its Library. Lyrics inside music files work right away. Android 10 and later hide `.lrc` files from music apps, so to use those, open **Library > Manage** and choose your music folder under **Lyrics files**. Glint can only read files in the folder you choose, and doesn't change them.

The phone web player and Car Thing show the same lyrics while the desktop app is open, including the ones you picked or retimed there. For the Car Thing, install the newest `glint-deskthing.zip` too.

### Lyrics in Latin letters

Glint can spell out lyrics in other scripts so you can sing along. In **Settings > Lyrics**, choose whether they appear below the lyrics or instead of them. Japanese uses Hepburn, Korean uses Revised Romanization, and Chinese uses pinyin with tone marks. Cyrillic and Greek work too.

This happens on your device, without an online service. It can get words wrong, mostly Japanese names and kanji that a song reads in its own way. Cantonese songs get Mandarin pinyin, since both are written with the same characters.

### Files and folders without the library

On desktop, you can also play music without adding it to the Library. On Home, choose **Open files** or **Open folder**, or drop music onto the window. While local music plays, Glint's controls, lyrics, and overlays follow it. Choose **Stop** to go back to your other apps.

### OBS

1. Design an overlay in Glint's OBS view and copy its URL.
2. In OBS, add a **Browser** source and paste the URL.

Keep Glint running while you stream. The overlay is served from `http://127.0.0.1:4190/obs`.

If OBS runs on another computer, choose **Copy link** next to **OBS on another computer** instead, and paste that link into the Browser source there within 10 minutes. It pairs that OBS once, and other Browser sources in it work too. If the source shows a pairing page later, paste a new link, or right-click the source, choose **Interact**, and type the code from **Settings > Other screens**.

### Phones, tablets, and DeskThing

While the desktop app is running, other devices on your network can open:

- `http://<your-computer-ip>:4190/` for the web player
- `http://<your-computer-ip>:4190/deskthing/` for the Car Thing player

Each device has to be paired once. Scan the QR code in **Settings > Other screens** with your phone and it's ready. If you typed the address instead, the page asks for the 6 digits shown next to the QR code. Codes work once and change every few minutes. Devices you used before pairing was added have to pair once too.

The same page lists your paired devices, where you can remove them. A device also has to pair again when you clear its browser data, use another browser, or when your computer gets a new IP address.

To install Glint on a Car Thing, add `glint-deskthing.zip` to DeskThing Server 0.11 or later. DeskThing on the same computer as Glint doesn't need pairing. DeskThing on another computer can't pair, so it only works with **Allow all devices without pairing** turned on.

> [!WARNING]
> Devices connect over plain HTTP, without encryption. Pairing keeps other people on your network from opening Glint, but someone who can spy on the network's traffic could see what's playing or copy a device's access. Block port `4190` in your firewall on networks you don't trust. With **Allow all devices without pairing** turned on, anyone on your network can see what's playing and control playback.

### Spotify Soloist

Open the Soloist tab in **Settings**, download Soloist (it comes directly from Spotify's servers), and enter an API key from the [Spotify developer dashboard](https://developer.spotify.com/dashboard). You don't need Soloist for lyrics, themes, or basic playback controls. It isn't available in the Android app.

Spotify doesn't let apps move or remove queued songs, so Glint works around it: it re-adds songs in the new order and skips the ones you removed. Glint mutes Spotify for a moment while it skips. Other Spotify apps still show the original queue, and your changes are lost if you close Glint.

## Development

Glint uses [Tauri 2](https://tauri.app) and Rust for the native app, with React 19, TypeScript, and Tailwind CSS 4 for the interface.

You'll need [Bun](https://bun.sh), [stable Rust](https://rustup.rs), and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your OS.

```sh
git clone https://github.com/RealEzra/Glint.git
cd Glint
bun install
bun run tauri dev
```

This repository uses SHA-256 Git objects, so you'll need Git 2.29 or later, and some Git tools may not support it.

To work on the interface without the native app, run `bun run dev` and open `http://localhost:1420/?demo=1` for sample data.

### Commands

| Command | Purpose |
| --- | --- |
| `bun run tauri dev` | Run the desktop app |
| `bun run tauri build` | Build installers into `src-tauri/target/release/bundle/` |
| `bun run dev` | Run only the interface in a browser |
| `bun run build` | Type-check and build the interface |
| `bun test` | Run the interface tests |
| `cargo test` (in `src-tauri/`) | Run the Rust tests |
| `bun run tauri android dev` | Run on an Android device or emulator |
| `bun run tauri android build --apk` | Build an Android APK |
| `bun run build:deskthing` | Build `glint-deskthing.zip` |
| `bun run build:demo` | Build the web demo into `dist-demo/` |
| `bun run build:site` | Build the website and demo into `dist-site/` |

Before building the DeskThing package, run `bun install --cwd deskthing-app`. Android builds also need the Android SDK, the NDK, and Java 17.

`bun run tauri build` also creates signed update files, which requires `TAURI_SIGNING_PRIVATE_KEY`. For a local build without a key, turn off `createUpdaterArtifacts` in [tauri.conf.json](src-tauri/tauri.conf.json).

### Project layout

| Path | Contents |
| --- | --- |
| [`src/`](src) | React interface |
| [`src-tauri/src/`](src-tauri/src) | Rust backend: media, audio capture, local files, local server, Soloist |
| [`src-tauri/gen/android/`](src-tauri/gen/android) | Android project and Kotlin media bridge |
| [`deskthing-app/`](deskthing-app) | DeskThing app |
| [`site/`](site), [`worker/`](worker) | Website and Cloudflare Worker |
| [`tests/`](tests) | Unit tests |

### Releases

Before a release, rename **Unreleased** in [CHANGELOG.md](CHANGELOG.md) to the new version and date, such as `## 0.4.0 - 2027-01-10`. Glint shows that section after the update and in **Settings > System**, and it goes into the GitHub release notes.

Pushing a `v*` tag runs the [release workflow](.github/workflows/release.yml), which builds every platform and publishes a GitHub release. Tags containing a hyphen, such as `v0.1.1-dev.1`, become prereleases. If one Mac version is missing afterwards, run the workflow by hand with that tag and choose it under **only**. Stable tags also [deploy the website](.github/workflows/deploy-site.yml).

## Contributing

Bug reports and pull requests are welcome. Please run `bun test` and `bun run build` before opening a pull request.

Spotify features must stick to official interfaces: Soloist, the operating system's media controls, and public oEmbed. Please don't add `librespot`, `spclient`, or other unofficial clients.

## License

[MIT](LICENSE) © 2026 Ezra Dulaney

The Japanese dictionary comes from mecab-ipadic, and pinyin from [pinyin-pro](https://github.com/zh-lx/pinyin-pro). Their licenses are in [THIRD-PARTY-NOTICES.txt](public/THIRD-PARTY-NOTICES.txt).
