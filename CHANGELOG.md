# Changelog

What's new in each version of Glint. The app shows this file too, so write it for the people who use Glint.

## Unreleased

### New
- **Stats for nerds:** see a song's audio quality, BPM, key, and credits from its file, and a frame rate counter for the visualizers. Turn it on in **Settings > System**.
- **BPM, key, and credits for more songs:** see a song's tempo and key from GetSongBPM, and who wrote, produced, and played on it from MusicBrainz. It works with music from other apps too, including Spotify with crossfade. Turn on **Look up BPM, key and credits online** under Stats for nerds.
- **ListenBrainz:** send the songs you play to your free ListenBrainz account. Plays wait safely while you're offline. Connect it in **Settings > System**.
- **Discord status:** show the song you're playing on your Discord profile, with its cover and time. Turn it on in **Settings > System**.
- **Smoother visualizers:** choose 30 or 60 frames per second, or as many as your screen can show, in **Settings > Visualizer**.
- **Visualizers on the beat:** visualizers pulse with the song's beat while **React to the music** is on. Song details also shows an estimated BPM when the file and GetSongBPM don't have one. Turn the pulse off with **Follow the beat** in **Settings > Visualizer**.
- **Your own lyrics:** songs you play from your computer can use a `.lrc` file with the same name in the same folder, or lyrics saved inside the music file, including synced lyrics in MP3 tags. They work offline.
- **Song details and your own lyrics on Android:** see the audio quality, BPM, key, and credits of songs in your library, and use lyrics saved inside your music files. To use `.lrc` files next to your songs too, choose your music folder in **Library > Manage**.
- **Backup and restore:** save your settings, playlists, favorites, notes, and listening history in one file, and bring them back on any computer or phone. Find it in **Settings > System**.
- **Fix wrong lyrics:** pick another version, write or paste your own, or hide them. Timing is now saved for each song. Choose **Change lyrics** on the Lyrics page.
- **Start with the computer and close to the tray:** open Glint when you sign in, and keep it running after you close the window. Both are off until you turn them on in **Settings > System**.
- **Smart playlists:** playlists that fill themselves, such as your most played, recently added, or never played songs. Choose by artist, genre, year, plays, or favorites. Find them in **Library > Playlists**.
- **Import and export playlists:** open M3U playlists from other players, and save yours for them. Find both in **Library > Playlists**.
- **Equalizer:** change how songs from your library sound with 10 bands, or pick a preset such as **More bass** or **Vocals**. Find it in **Settings > Player**.
- **Playback speed:** play songs from your library at half to double speed without changing their pitch. Find it in the player's **•••** menu or **Settings > Player**.
- **No pause between songs:** songs from your library now follow each other without a gap on desktop. To fade them into each other instead, turn on **Blend songs together** in **Settings > Player**.
- **Even out volume:** play loud and quiet songs from your library at about the same volume, using the ReplayGain values in their files. Turn it on in **Settings > Player**.
- **Year in review:** see your listening time, top artists, top songs, and habits for any year on cards you can save or share as pictures. Open it from **Stats**.
- **The same lyrics everywhere:** the phone web player and Car Thing show your `.lrc` files, lyrics from music files, and the lyrics and timing you chose for a song. For the Car Thing, update the Glint app in DeskThing too.
- **Pair your devices:** phones, tablets, and other computers now need a code before they can see or control your music, so pair each one once after this update. Scan the code in **Settings > Other screens**, or open Glint on the device and type the digits. OBS and DeskThing on the same computer keep working. For OBS on another computer, copy the new link in **Settings > Stream overlay**.
- **Lyrics in Latin letters:** sing along to Japanese, Korean, Chinese, Cyrillic, and Greek songs with the words spelled out below the lyrics or instead of them. It works offline. Turn it on in **Settings > Lyrics**.
- **Continue your last queue:** after a restart, pick up your library songs where you stopped, with the same queue. Choose **Continue** in your library, or press play when nothing else is playing.
- **Clear, undo, and save Up next:** clear the songs up next from your library, take back a change, or save the queue as a playlist.
- **Select several songs:** hold a song on your phone, or click with Ctrl or Shift on a computer, then play, queue, favorite, or remove the songs together, or add them to a playlist.
- **Browse by genre:** find your music by genre in **Library > Genres**.
- **Find things faster in big libraries:** jump to a letter in your songs, albums, artists, and genres, and sort albums by artist, year, or when you added them.
- **What's new:** Glint shows what changed after an update. You can find every version in **Settings > System**.

### Improved
- Stats count the time you really listened, instead of the whole song.
- Songs on repeat count each time they play.
- Listening history has no limit anymore. It used to keep the last 2,000 plays.
- Glint asks before removing a folder from your library.
- Going back returns you to the same place in a list, with your library search still there.
- The stream overlay hides when it loses its connection to Glint, and comes back by itself. Refresh it once in OBS after this update.
- Websites can't use Glint's local server anymore. If a phone or other screen can't connect, open Glint by the computer's IP address.

### Fixed
- Plays could go missing from Stats after a restart.
- Late-night listening could count toward the wrong day.
- When LRCLIB was down for a moment, Glint could remember a song as having no lyrics for up to two weeks. Now it says so and lets you try again.
- Shuffle and repeat no longer show where they did nothing, such as for music from other apps.
- A note you were writing was lost when the next song started. Notes now stay on the song you opened them for, and save when you close them.
- Back on Android closes menus and windows and goes back a page, instead of leaving Glint.
- A problem on one page or in one music file no longer takes down all of Glint.
- Lyrics on the stream overlay could be missing or stuck unless lyrics were also open in Glint.
- The stream overlay's animations no longer restart twice a second, and a corner radius of 0 gives square corners.
- Playing a song from the library's search results queues every match, not just the few shown.
- Mac downloads are now signed, so macOS should let you open Glint from **System Settings > Privacy & Security** instead of calling it damaged.
- Space presses the button you moved to with the keyboard, instead of always playing or pausing. Shortcuts like **L** and **F** no longer go off while a menu or window is open.

## 0.3.1 - 2026-12-23

### New
- **A new mini widget:** bar, card, and large layouts with a see-through background. It snaps to screen edges, has a right-click menu, and can let clicks pass through.
- **Your own shortcuts:** change or turn off the media shortcuts in **Settings > System**. They now start as `Ctrl+Alt+P` and `Ctrl+Alt` with the arrow keys.
- **Up next panel:** see and edit the queue from the player bar.
- **Better library search:** search songs, albums, artists, and playlists at once.

### Improved
- Play songs again from Recently played.
- Button text is readable on every accent color.
- Screen readers announce song changes.

### Fixed
- The taskbar icon follows the music again.
- Glint finds updates more reliably, with fewer error messages.

## 0.3.0 - 2026-12-23

### New
- **Settings search:** find any setting by typing what you're looking for.
- **Connect with a QR code:** scan it to open Glint on your phone.
- **Dock mode on Android:** open the player when the phone starts charging, with landscape, brightness, and Do Not Disturb options.
- **Volume of each app on Android:** needs Shizuku and Android 13 or later.

### Improved
- Settings are sorted into sections, and each can be reset.
- Every Ambient layout has the same tools, and they fade out when you're not using them.
- Home starts with what's playing, what's next, and your library.
- Glint follows your system's reduced motion setting.
- Glint asks before clearing stats or deleting a playlist.

### Fixed
- Lyrics show on the Car Thing while it follows the Glint app.

## 0.2.0 - 2026-12-23

### New
- **Music library:** browse, search, and play your own music on desktop and Android, with favorites and playlists.
- **Open files and folders:** play music on desktop without adding it to the library.
- **Edit the Spotify queue:** play, move, and remove songs through Soloist.
- **Visualizers on Android**, plus a landscape layout and full screen.

### Improved
- Volume stays the same across the main window, mini widget, and Soloist.

## 0.1.0 - 2026-12-22

The first version of Glint: an ambient player, synced lyrics, visualizers, listening stats, a mini widget, and overlays for OBS and DeskThing.
