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

- **Ambient player:** 10 design themes, 6 layouts, and colors that shift smoothly with the album art. The **Stage** layout fills the window with the cover and large lyrics, and the cover moves with the beat. Covers can spin as vinyl, with a tonearm you drag to scrub.
- **Karaoke and synced lyrics:** animated lyrics from [LRCLIB](https://lrclib.net), with timing adjustment for tracks that are slightly off. Your own `.lrc` files work too, and you can swap, edit, or retime the lyrics of any song. Sing along with quieter vocals in your own key, practice a verse, sing it back line by line, catch missing words, play a typing game alone or with someone, or turn lines into a lyric card or a short video.
- **Music library:** browse, search, and play your own music on desktop and Android, with favorites, star ratings, playlists, smart playlists that fill themselves, a queue, shuffle, and repeat. Plays MP3, M4A, FLAC, OGG, Opus, and WAV files.
- **A seek bar that knows the song:** it shows your bookmarks, favorite moments, and the part you repeat, and the lyrics at the place you point at once you've opened them.
- **Mini widget:** a see-through player that floats over your other windows, as a thin bar, a card, or a large view with lyrics. It snaps to screen edges, and mouse clicks can pass through it.
- **Visualizers:** 9 built-in effects driven by your system audio and its beat, plus a studio for building your own from 13 kinds of layers, each with its own colors, movement, and reactions to the music. Share them as files.
- **Glint Jam:** listen to the same song as your friends at the same time, with a shared queue, votes to skip, and reactions. Pass the aux, score each other's songs, or let two songs duel.
- **Party Jukebox:** show a code on your TV, and guests who scan it can add songs from your library, but do nothing else.
- **Effects (desktop only):** a filter, echo, reverb, moods such as slowed + reverb and nightcore, quieter vocals for karaoke, rewind, and a practice mode, for songs that Glint plays itself. A paired phone can be the effects pad.
- **Studio:** VU meters, loudness, a spectrum, an oscilloscope, a tape deck, and other tools you can arrange. Play along on keys and drums with an arpeggio and loops, conduct the song, shuffle its bars, draw a rhythm into it, remix it on pads, or mix two songs on **Two decks**.
- **For you:** mixes that flow from song to song, memories, a weekly recap, your favorite moments of songs (also as a video), mixtapes with two sides that you can send as a link or as a file with the music in it, a map of your music, albums you never played, an evening you draw as a line, an hour of radio from your own listening, a song of the day, and quizzes about your own music.
- **Listening stats:** play counts, trends, top tracks, and top artists, all stored on your device. Turn any year into cards you can save or share as pictures. You can add your Spotify streaming history, and leave out apps that shouldn't count.
- **Credits:** who wrote, played and produced a song, from your music files. If you allow it, credits can also come from [credits.fm](https://credits.fm). Turn that on in **Settings > General**.
- **Stats for nerds:** audio quality, BPM, and key from your music files, and a frame rate counter for the visualizers. If you allow it, BPM and key can also come from [ReccoBeats](https://reccobeats.com). Without a BPM from either, Glint estimates one from the sound while visualizers listen to it. Turn it on in **Settings > General**.
- **Scrobbling (optional):** send what you play to [ListenBrainz](https://listenbrainz.org), with a queue for when you're offline.
- **Discord status (optional, desktop only):** the current song on your Discord profile, gone when you pause.
- **Backup and restore:** settings, playlists, notes, and listening history in one file you can move between devices. Restoring adds to what you have and deletes nothing. Glint also saves a backup on your device every week and keeps the last three, and you can go back to any of them. On desktop, it can also copy them to a folder you choose.
- **OBS overlays:** transparent now-playing and lyrics widgets in 8 layouts and 8 themes.
- **Stream tools:** song commands and requests for your chat through Streamer.bot and similar tools, and a list of the songs you played.
- **Other screens:** open Glint from a TV, phone, or tablet on your network, or run it on a Spotify Car Thing through DeskThing. Choose music from your library on a TV or the Car Thing too, or play **Guess the song** or have a **Karaoke night** on the TV, with your phones.
- **Lights (desktop only):** PC lights, LED strips, and smart bulbs that follow the music, each with its own style if you like.
- **Music servers (desktop only):** play music from Downtify, Navidrome, and other Subsonic servers.
- **Looks:** save how Glint looks and share it with a link or file.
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

To use a phone as a music display, turn on dock mode in **Settings > General**. It can open when the phone starts charging, stay in landscape, and turn on Do Not Disturb.

The **Library** on Android needs access to music and audio, and Glint asks when you open it. Your music keeps playing with the screen off, with lock screen and headset controls.

Visualizers on Android need the microphone permission, because Android requires it to read playing audio. Glint asks only when you turn them on and never uses the microphone. Some phones block this feature.

### Platform support

| | Windows | Linux | macOS | Android |
| --- | :---: | :---: | :---: | :---: |
| Detect and control other apps | ✅ | ✅ | Some, see below | ✅ |
| System volume control | ✅ | ✅ | ✅ | ✅ |
| Audio-reactive visualizers | ✅ | ✅ | macOS 14.2+ | ✅ |
| Music library and local files | ✅ | ✅ | ✅ | ✅ |

On macOS, Glint shows and controls Spotify, Apple Music, and VLC. On macOS 14.2 or later, it also shows songs from YouTube, YouTube Music, Spotify, SoundCloud, TIDAL, Deezer, Bandcamp, and Apple Music in Safari, Chrome, Brave, Edge, Arc, Vivaldi, and Opera. It reads the title of the tab, so it can't control those songs, and they have no cover or length. macOS doesn't let Glint follow Firefox, TIDAL's own app, or other apps, but visualizers react to all of them.

Glint only looks at a browser's tabs while that browser plays sound, and only uses tabs on those sites. It skips private windows, except in Safari, which doesn't say which windows are private.

macOS asks before Glint may control each app and before it may listen to your Mac's sound, and may ask again after an update. If you chose **Don't Allow**, change it in **System Settings > Privacy & Security**, under **Automation** or **System Audio Recording**.

Which local formats play depends on your system's web engine, especially on Linux. Planned work is tracked in [TODO.md](TODO.md).

## Using Glint

### Keyboard shortcuts (desktop)

These work while you use other apps. Change them or turn them off in **Settings > Keyboard shortcuts**.

| Shortcut | Action |
| --- | --- |
| `Ctrl+Alt+P` | Play or pause |
| `Ctrl+Alt+→` | Next song |
| `Ctrl+Alt+←` | Previous song |
| `Ctrl+Alt+G` | Open or close the mini widget |
| `Ctrl+Alt+K` | Let clicks pass through the mini widget, or stop |

### Start with the computer and close to the tray (desktop)

Both are off at first. Turn them on in **Settings > General**.

- **Start with the computer** opens Glint when you sign in.
- **Close to the tray** hides the window when you close it. Local music, the mini widget, overlays, and other screens keep working. Click the tray icon or open Glint again to bring the window back. To quit, choose **Quit Glint** in the tray icon's menu.

### Library

Open **Library** and choose **Add folder**. Glint remembers your folders and checks them for changes each time it opens. To pick up new files sooner, choose **Manage**, then **Rescan**. On Android, the Library lists all the music on your phone, except clips under 30 seconds. You can show those too under **Manage**.

Use the **•••** menu on a song, album, or artist, or right-click a song, to play it next, add it to the queue, or add it to a playlist. You can also press `Ctrl+K` to search, then `Shift+Enter` to play a song next or `Ctrl+Enter` to add it to the queue. If another song replaces your queue, choose **Undo** to get it back. Glint never changes or deletes your music files, and playlists stay on the device where you made them.

### Smart playlists

In **Library > Playlists**, choose **New smart playlist**. Start with a ready-made one, such as **Most played** or **Never played**, or set your own rules for artist, genre, year, plays, and when songs were added. The list updates as you play and add music. Plays come from your listening history, so they count from when you started using Glint.

To keep a list as it is now, open its **•••** menu and add the songs to a normal playlist.

### Playlists from other players

In **Library > Playlists**, choose **Import** to open `.m3u` and `.m3u8` files from players such as VLC or foobar2000. Glint finds the songs in your library, even if the files are in another folder or came from another computer, and lists any it can't find. To use a playlist somewhere else, open it and choose **Export**.

### Equalizer and playback speed

Both are in **Settings > Sound** and work for songs Glint plays itself, not for music from other apps. That page only shows while Glint plays your own music. The equalizer has 10 bands and some presets. When you raise a band, Glint turns the whole song down a little so it can't distort. Speed goes from half to double and keeps the pitch. While a song plays, you can also change it from the player's **•••** menu.

### Speakers and headphones

On Windows, choose where Glint's own songs play under **Play songs through** in **Settings > Sound**. Other apps stay on the speakers they use. If you unplug the device, Glint goes on with the one Windows uses, and comes back when you plug it in again. On all systems, each device keeps its own equalizer.

### Wake up with music (desktop)

Open the sleep timer in the player, choose **Wake up with music**, and set a time, days, and songs. The music starts very quietly and reaches the volume you chose after 10 minutes, along with your lights. Glint has to be open, also in the tray. On Windows it wakes a sleeping computer, unless the power plan doesn't allow it, which the alarm's window tells you. On macOS and Linux, keep the computer on.

### Gapless playback and crossfade

Songs from your library follow each other without a pause. On desktop, you can also fade them into each other for up to 12 seconds with **Blend songs together** in **Settings > Sound**. Songs that follow each other on an album don't fade, since many albums are made to flow on their own. Skipping to another song always changes right away.

Under **How songs blend**, choose what happens during the fade, such as a filter sweep, an echo, or a tape stop. **Beat-matched** lines up the beats of two songs with a similar tempo, and **Auto** picks what fits.

### Effects, karaoke, and practice (desktop)

While Glint plays your own music, open **Effects** in the player. Hold the keys `1` to `6` for quick effects. Effects are off again the next time you open Glint. Karaoke makes whatever is in the middle of the recording quieter, which is usually the voice, so how well it works depends on the song.

### Jam

Open **Jam**, start one, and send your friends the link or the code. Everyone needs Glint. The Jam never sends the music itself: each person plays the song from their own library, their music server, or Spotify (with [Soloist](#spotify-soloist)), and Glint shows who doesn't have it.

The host can give people a role in the list of people: the **DJ** has the effects, and everyone hears them. A **co-host** controls the music and the queue, and a **listener** adds no songs. Without a DJ, the host has the effects, or with **Take turns as DJ** whoever's song plays. **Everyone changes the effects** opens them to all. You hear effects when Glint plays the song itself on a computer.

If you have a music server, you can add a guest account on it to the link, under the Jam's **Options**. Friends on a computer then hear songs they don't have from there, for as long as the Jam goes on. Make an account just for this and never use your own: its password is in the link, and it works until you change it on your server.

With **Pass the aux**, everyone picks one song at a time, in turn, and the others score it. The host turns it on.

The names you choose, the songs in the Jam, votes, scores, reactions, roles, and the DJ's effects go through Glint's server on Cloudflare. They're deleted when the Jam ends, which is 10 minutes after everyone has left or after 24 hours. Anyone with the link can join, up to 16 people, until the host locks the Jam. People who were in it before can still come back, unless the host removed them.

When it's over, choose **Keep the songs** to save the ones you have as a playlist.

### Karaoke night on a TV

Open Glint on a [TV or another display](#tv-and-looks), press OK on the remote and choose **Karaoke night**. Up to twelve people join with phones that are paired with Glint. Tap the microphone there, choose songs from your library, and set the key for your voice. Everyone sings once before anyone sings twice. The singer on the record is quieter meanwhile, and songs need lyrics with timing. Afterwards your queue and effects are back as they were.

### Guess the song on a TV

Open Glint on a [TV or another display](#tv-and-looks), press OK on the remote and choose **Guess the song**. Up to six people join by scanning the code, with phones that are paired with Glint. The questions come from your own library.

### Even volume between songs

Some songs are mastered louder than others. In **Settings > Sound**, set **Even out volume** to **By song**, or to **By album** to keep the quiet songs on an album quieter. Glint uses the ReplayGain values that programs such as foobar2000 or MusicBrainz Picard save in music files, and never changes the files. Songs without a value are turned down a little to match the rest. Glint doesn't raise quiet songs past full volume, so on Android, where you set the volume on the phone itself, songs are only turned down.

### Your own lyrics

Glint looks for lyrics with your music before it asks LRCLIB. Put a `.lrc` file with the same name next to the song, such as `Song.flac` and `Song.lrc`, or save lyrics inside the music file, for example with Mp3tag or MusicBee. Synced lyrics in MP3 tags (SYLT) work too. If only LRCLIB has synced lyrics, Glint shows those.

The Android app does the same for songs in its Library. Lyrics inside music files work right away. Android 10 and later hide `.lrc` files from music apps, so to use those, open **Library > Manage** and choose your music folder under **Lyrics files**. Glint can only read files in the folder you choose, and doesn't change them.

The phone web player and Car Thing show the same lyrics while the desktop app is open, including the ones you picked or retimed there. For the Car Thing, install the newest `glint-deskthing.zip` too.

### Lyrics in Latin letters

Glint can spell out lyrics in other scripts so you can sing along. In **Settings > Lyrics**, choose whether they appear below the lyrics or instead of them. Japanese uses Hepburn, Korean uses Revised Romanization, and Chinese uses pinyin with tone marks. Cyrillic and Greek work too.

For Japanese, you can also turn on **Furigana**, small kana above the kanji on the Karaoke page.

This happens on your device, without an online service. It can get words wrong, mostly Japanese names and kanji that a song reads in its own way. Cantonese songs get Mandarin pinyin, since both are written with the same characters.

### Files and folders without the library

On desktop, you can also play music without adding it to the Library. On Home, choose **Open files** or **Open folder**, or drop music onto the window. While local music plays, Glint's controls, lyrics, and overlays follow it. Choose **Stop** to go back to your other apps.

### OBS

1. Design an overlay in **Settings > Stream overlay** and copy its URL.
2. In OBS, add a **Browser** source and paste the URL.

Keep Glint running while you stream. The overlay is served from `http://127.0.0.1:4190/obs`. When you change the design in Glint, OBS follows by itself. Links from Glint 0.6.0 and earlier keep their old design, so paste a new one once.

If OBS runs on another computer, choose **Copy link** next to **OBS on another computer** instead, and paste that link into the Browser source there within 10 minutes. It pairs that OBS once, and other Browser sources in it work too. If the source shows a pairing page later, paste a new link, or right-click the source, choose **Interact**, and type the code from **Settings > Phones and TVs**.

If you'd rather use OBS's own text and image sources, turn on **Song and cover as files** in **Settings > Chat and requests** and choose a folder. Glint keeps the song in `now-playing.txt` and its cover in `cover.png` there.

### Chat commands and song requests

In **Settings > Chat and requests**, turn on **Allow chat commands** and copy a link into Streamer.bot (**Fetch URL**) or another tool that can open a web address. Glint never signs in to Twitch, YouTube, or Kick. Requests work while Glint plays from its library.

Don't show the links on stream. If someone sees one, choose **Make a new key** to replace them all.

### TV and looks

Open **Settings > Phones and TVs** for the address to open on your TV, or to fill a display connected to your computer. Press OK on the remote for controls, or to choose music from your library. TV browsers need to be based on Chrome 111 or later.

For parties, turn on **Party Jukebox QR** there. While Glint plays your own music, guests can scan the code on the TV, browse your library, and add songs: five each, then one every two minutes. They can't control anything else. The code stops working when you turn it off.

Save and share looks in **Settings > Appearance**. To add yours to the [gallery](https://glintmedia.app/looks), open a pull request with its file and a screenshot in [site/looks/](site/looks).

### Lights (desktop)

Turn on **Settings > Lights**, then choose **Add lights**.

| Lights | What you need |
| --- | --- |
| RAM, motherboards, coolers, and graphics cards | [OpenRGB](https://openrgb.org) with its SDK server running, and iCUE or MSI Center closed. If a fan header has no size, set it in OpenRGB. |
| LIFX | Nothing else. Strips show a color for each zone, and other lights one color. |
| Govee | **LAN Control** turned on for the light in the Govee Home app. Not every model has it. The whole light shows one color, and other apps that use Govee's LAN Control on the same computer have to be closed. |
| WLED | Nothing else. |
| Philips Hue and IKEA DIRIGERA | The hub. You press its button to pair. |
| Bulbs in Google Home and most other brands | [Home Assistant](https://www.home-assistant.io), with a long-lived access token. Share Matter bulbs with it, and they stay in Google Home too. |

The **Beat** and **Spectrum** styles need **React to the music**. Bulbs behind a hub or Home Assistant always change slowly. When you turn this off or quit, Glint puts back the colors your lights had, but not effects or scenes they were running. After a crash, it does this the next time it opens. WLED strips that are off stay off.

> [!WARNING]
> Glint limits flashing, but can't promise lights are safe for everyone with photosensitive epilepsy.

### Music servers (desktop)

In **Settings > Music server**, enter your server's address, username, and password. For Downtify, use an app password from its **Settings > Apps > Subsonic apps**. Without https, use the server's IP address on your network. Then switch to the server at the top of **Library**. Playlists you make in Glint can mix its songs with your files.

### Phones, tablets, and DeskThing

While the desktop app is running, other devices on your network can open:

- `http://<your-computer-ip>:4190/` for the web player
- `http://<your-computer-ip>:4190/deskthing` for a landscape page for small screens

Each device has to be paired once. Scan the QR code in **Settings > Phones and TVs** with your phone and it's ready. If you typed the address instead, the page asks for the 6 digits shown next to the QR code. Codes work once and change every few minutes. Devices you used before pairing was added have to pair once too.

The same page lists your paired devices, where you can remove them. A device also has to pair again when you clear its browser data, use another browser, or when your computer gets a new IP address. If your computer has more than one network or uses a VPN, choose which address to show on that page.

To install Glint on a Car Thing, add `glint-deskthing.zip` to DeskThing Server 0.11 or later. DeskThing on the same computer as Glint doesn't need pairing. DeskThing on another computer can't pair, so it only works with **Allow all devices without pairing** turned on.

To choose music there, swipe down from the top and tap **Library**. Turn the dial to move through the list, press it to pick, and press Back to go back. To open it with a button, give that button the **Open Library** action in DeskThing.

> [!WARNING]
> Devices connect over plain HTTP, without encryption. Pairing keeps other people on your network from opening Glint, but someone who can spy on the network's traffic could see what's playing or copy a device's access. Block port `4190` in your firewall on networks you don't trust. With **Allow all devices without pairing** turned on, anyone on your network can see what's playing and control playback.

### Spotify Soloist

Open **Settings > Spotify Soloist**, download Soloist (it comes directly from Spotify's servers), and enter an API key from the [Spotify developer dashboard](https://developer.spotify.com/dashboard). You don't need Soloist for lyrics, themes, or basic playback controls. It isn't available in the Android app or on Intel Macs.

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

### Dev tools

Glint has tools for finding bugs in Glint itself: they simulate songs, dates, surprises, Jams, devices and bad connections, and show logs, the current state and how fast everything runs. Open them with **Ctrl+Shift+D** (**⌘⇧D** on a Mac), or search for "Dev tools" with Ctrl+K. They can also have a window of their own.

Development builds always have them. In an installed Glint they're off. To turn them on, put a file called `devtools.json` in Glint's data folder, then restart Glint:

```json
{ "enableDevToolsIKnowWhatImDoing": true }
```

| System | Data folder |
| --- | --- |
| Windows | `%APPDATA%\com.ezra.glint` |
| macOS | `~/Library/Application Support/com.ezra.glint` |
| Linux | `~/.local/share/com.ezra.glint` |
| Android | No file needed: tap the version number in Settings seven times |

**My data and test data.** Under **Data**, Glint can switch to a second set of settings, playlists, history and library, and back. Switching restarts Glint. Nothing done with test data changes your own, and it doesn't reach ListenBrainz, Discord, lights or weekly backups unless you allow it. It starts as a copy, without accounts and passwords, and can also begin empty or with a made-up library. Development builds start with test data. Both sets use the same music files, which Glint never changes.

**Simulations** never count in your stats and aren't sent anywhere. They show things right away that normally need a wait, luck or a certain day, and open the page where you can see them. A badge at the top shows what's made up and stops it. The few that change what's saved only work with test data.

**Bug snapshot**, under **Logs** and **Info**, saves logs, state and versions in one file. It can leave out songs, people, folders and addresses. Look through the file before you share it.

Good to know: `tauri dev` can't restart by itself, so after switching the data, start it again. Logs are only kept in memory. Overlays and pages opened in a browser on the same computer report their errors there too, but other devices don't, and Android's own log is in `adb logcat`. To see the Android layout in a browser, run `bun run dev` and open `http://localhost:1420/?demo=1&android=1`.

### Project layout

| Path | Contents |
| --- | --- |
| [`src/`](src) | React interface |
| [`src/dev/`](src/dev) | Dev tools, only loaded when they're on |
| [`src-tauri/src/`](src-tauri/src) | Rust backend: media, audio capture, local files, local server, Soloist |
| [`src-tauri/gen/android/`](src-tauri/gen/android) | Android project and Kotlin media bridge |
| [`deskthing-app/`](deskthing-app) | DeskThing app |
| [`site/`](site), [`worker/`](worker) | Website and Cloudflare Worker |
| [`tests/`](tests) | Unit tests |

### Releases

Before a release, rename **Unreleased** in [CHANGELOG.md](CHANGELOG.md) to the new version and date, such as `## 0.5.0 - 2027-01-10`. Glint shows that section after the update and in **Settings > General**, and it goes into the GitHub release notes.

Pushing a `v*` tag runs the [release workflow](.github/workflows/release.yml), which builds every platform and publishes a GitHub release. Tags containing a hyphen, such as `v0.1.1-dev.1`, become prereleases. GitHub sometimes has no Mac free, so the Mac build tries again by itself for about 10 hours and its downloads can arrive later than the others. If one is still missing after that, run the workflow by hand with that tag and choose it under **only**. Stable tags also [deploy the website](.github/workflows/deploy-site.yml), which includes the server for Jam. To try changes there with a prerelease, deploy them with `bun run deploy:site`.

## Contributing

Bug reports and pull requests are welcome. For a bug report, you can add the file from **Settings > General > Problem report**. It lists errors without personal details, but read it before you share it. Please run `bun test` and `bun run build` before opening a pull request.

First-time contributors will be asked to sign the [Contributor License Agreement](CLA.md) on their pull request. You keep full ownership of your own code while granting Glint permission to distribute and relicense contributions.

Spotify features must stick to official interfaces: Soloist, the operating system's media controls, and public oEmbed. Please don't add `librespot`, `spclient`, or other unofficial clients.

## License

[GNU AGPLv3](LICENSE) © 2026 Ezra Dulaney

You can use, change, and share Glint, also commercially. If you share it or a changed version, or let people use a changed version over a network, offer them its source code under the same license and keep the credit described in [NOTICE](NOTICE).

The Japanese dictionary comes from mecab-ipadic, and pinyin from [pinyin-pro](https://github.com/zh-lx/pinyin-pro). Their licenses are in [THIRD-PARTY-NOTICES.txt](public/THIRD-PARTY-NOTICES.txt).
