import type { SettingsTab } from "@/store/appStore";

export interface SettingsPage {
  id: SettingsTab;
  name: string;
  group: string;
  desc: string;
  only?: "desktop";
}

/** Every page of Settings, in the order they're listed. */
export const SETTINGS_PAGES: SettingsPage[] = [
  { id: "appearance", group: "Look and sound", name: "Appearance", desc: "Looks, theme, colors, motion and the app icon" },
  { id: "player", group: "Look and sound", name: "Player", desc: "The layout, album cover and buttons of the Ambient player" },
  { id: "lyrics", group: "Look and sound", name: "Lyrics", desc: "Size, timing, Latin letters and translation" },
  { id: "visualizer", group: "Look and sound", name: "Visualizer", desc: "What moves behind the Ambient player" },
  { id: "sound", group: "Look and sound", name: "Sound", desc: "Equalizer, speed and volume for songs from your library" },
  { id: "mini", group: "Screens and devices", name: "Mini widget", desc: "The small player over your other windows", only: "desktop" },
  { id: "deskthing", group: "Screens and devices", name: "Phones and TVs", desc: "Show Glint on other devices, or on a Car Thing", only: "desktop" },
  { id: "lights", group: "Screens and devices", name: "Lights", desc: "RAM, LED strips and smart bulbs that follow the music", only: "desktop" },
  { id: "obs", group: "Streaming", name: "Stream overlay", desc: "The current song in OBS, in a design you choose", only: "desktop" },
  { id: "chat", group: "Streaming", name: "Chat and requests", desc: "Chat commands, song requests and the songs you played", only: "desktop" },
  { id: "server", group: "Connections", name: "Music server", desc: "Play music from a server you or someone you know runs", only: "desktop" },
  { id: "soloist", group: "Connections", name: "Spotify Soloist", desc: "Spotify's queue and exact timing", only: "desktop" },
  { id: "sharing", group: "Connections", name: "Listening activity", desc: "ListenBrainz, Discord, which apps count, and earlier plays" },
  { id: "system", group: "Glint", name: "General", desc: "Updates, starting and closing, credits and stats for nerds" },
  { id: "shortcuts", group: "Glint", name: "Keyboard shortcuts", desc: "Keys that work in Glint and in other apps", only: "desktop" },
  { id: "backup", group: "Glint", name: "Backup and storage", desc: "Save, restore or reset your settings" },
];

export const settingsPage = (id: SettingsTab): SettingsPage => SETTINGS_PAGES.find((p) => p.id === id)!;

/** Pages about songs that Glint plays itself. They're hidden while something else plays, since they wouldn't do anything, but not while nothing plays. */
const FOR_OWN_SONGS: SettingsTab[] = ["sound"];

/** Whether Glint makes the sound: it plays its own song, or nothing plays and the next one could be its own. */
export const makesOwnSound = (localActive: boolean, hasTrack: boolean, hasMusic: boolean): boolean => localActive || (!hasTrack && hasMusic);

/** The pages for this device, group by group. */
export function settingsGroups(platform: "android" | "desktop", playsOwnSongs = true): { name: string; pages: SettingsPage[] }[] {
  const pages = SETTINGS_PAGES.filter((p) => (!p.only || p.only === platform) && (playsOwnSongs || !FOR_OWN_SONGS.includes(p.id)));
  return [...new Set(pages.map((p) => p.group))].map((name) => ({ name, pages: pages.filter((p) => p.group === name) }));
}

export interface SettingsEntry {
  label: string;
  desc: string;
  /** Other words people might search for. */
  keywords: string;
  tab: SettingsTab;
  /** The row to jump to. Without one, search only opens the page. */
  id?: string;
  /** Where to go when that row is hidden, such as the switch that shows it. */
  near?: string;
  only?: "android" | "desktop";
  /** Not listed until someone has found it by themselves. */
  secret?: boolean;
}

export const SETTINGS_INDEX: SettingsEntry[] = [
  { label: "Small surprises", desc: "Snow in December and other little things", keywords: "easter egg fun snow cat disco milestone", tab: "appearance", id: "setting-surprises" },
  { label: "Party mode", desc: "A slow rainbow across all of Glint", keywords: "rainbow colors gradient fun", tab: "appearance", id: "setting-party-mode", secret: true },
  { label: "Dark mode", desc: "Light or dark colors", keywords: "appearance light theme night brightness", tab: "appearance", id: "setting-dark-mode" },
  { label: "Looks", desc: "Theme, layout, colors and visualizer saved together", keywords: "color saved look share link import export gallery preset skin community", tab: "appearance", id: "setting-looks" },
  { label: "Design theme", desc: "How buttons, cards and menus look", keywords: "style look glass material brutalist fluent swiss hi-fi", tab: "appearance", id: "setting-design-theme" },
  { label: "Glass strength", desc: "How blurred the panels are", keywords: "blur transparent frosted theme", tab: "appearance", id: "setting-glass-strength", near: "setting-design-theme" },
  { label: "Tint the background from the album", desc: "On Home and in the Ambient player", keywords: "color colour cover material dynamic", tab: "appearance", id: "setting-album-background", near: "setting-design-theme" },
  { label: "Accent color", desc: "From the album cover, or one you pick", keywords: "colour palette album cover art dynamic adaptive tint", tab: "appearance", id: "setting-accent-color" },
  { label: "Custom theme", desc: "Your own colors, corners and borders", keywords: "color corner radius border opacity tint colour", tab: "appearance", id: "setting-custom-theme" },
  { label: "Animation feel", desc: "Bouncy, smooth or minimal", keywords: "expressive bouncy smooth minimal", tab: "appearance", id: "setting-animation-feel" },
  { label: "Album colors behind the app", desc: "A soft glow from the cover on every page", keywords: "background backdrop tint gradient ambient cover", tab: "appearance", id: "setting-app-backdrop" },
  { label: "Moving backgrounds", desc: "Drifting colors behind the player", keywords: "motion animation gradient ambient", tab: "appearance", id: "setting-ambient-background-motion" },
  { label: "Reduce motion", desc: "Follow what your system asks for", keywords: "accessibility animation system", tab: "appearance", id: "setting-follow-the-systems-motion-setting" },
  { label: "App icon", desc: "The logo and its color", keywords: "color logo", tab: "appearance", id: "setting-app-icon" },
  { label: "Play songs through", desc: "Speakers or headphones for songs from your library", keywords: "output device audio speakers headphones headset sound card dac bluetooth earbuds route", tab: "sound", id: "setting-output-device", near: "setting-equalizer", only: "desktop" },
  { label: "Equalizer", desc: "10 bands and presets", keywords: "eq sound bass treble tone bands presets boost", tab: "sound", id: "setting-equalizer" },
  { label: "Playback speed", desc: "Slower or faster at the same pitch", keywords: "faster slower tempo rate podcast audiobook", tab: "sound", id: "setting-playback-speed" },
  { label: "Blend songs together", desc: "Fade each song into the next", keywords: "crossfade gapless fade transition overlap mix", tab: "sound", id: "setting-crossfade", only: "desktop" },
  { label: "How songs blend", desc: "Filter sweep, echo, tape stop and more", keywords: "transition crossfade sweep echo tape vinyl beat match static dj auto", tab: "sound", id: "setting-transition", near: "setting-crossfade", only: "desktop" },
  { label: "Even out volume", desc: "Play quiet and loud songs about equally loud", keywords: "replaygain replay gain normalize normalization loudness level sound check loud quiet r128", tab: "sound", id: "setting-even-volume" },
  { label: "Find BPM and loudness", desc: "Listen through your songs once", keywords: "measure analyze analyse scan tempo bpm loudness replaygain waveform beat detect", tab: "sound", id: "setting-measure", only: "desktop" },
  { label: "Ambient layout", desc: "How the full-screen player is arranged", keywords: "player widget style split karaoke classic deck pill big art vinyl card", tab: "player", id: "setting-ambient-layout" },
  { label: "Album cover shape", desc: "Rounded, square, circle or vinyl", keywords: "vinyl circle square rounded squircle", tab: "player", id: "setting-album-cover-shape" },
  { label: "Hide controls when idle", desc: "Fade the buttons out while music plays", keywords: "ambient buttons fade auto clean", tab: "player", id: "setting-hide-controls-when-idle" },
  { label: "Show the song's shape", desc: "Loud and quiet parts on the seek bar", keywords: "waveform wave form seek bar progress soundcloud", tab: "player", id: "setting-seek-shape", only: "desktop" },
  { label: "Mini widget", desc: "A small player over your other windows", keywords: "floating glass small window picture in picture pip overlay desktop", tab: "mini", id: "setting-mini-widget", only: "desktop" },
  { label: "Click through the widget", desc: "Clicks go to what's behind it", keywords: "mini clickthrough mouse ignore locked stuck", tab: "mini", id: "setting-mini-click-through", only: "desktop" },
  { label: "Widget layout", desc: "Bar, card or large", keywords: "mini bar card large size", tab: "mini", id: "setting-mini-layout", only: "desktop" },
  { label: "Widget style", desc: "Its own theme, or the same as Glint", keywords: "mini theme design look", tab: "mini", id: "setting-mini-style", only: "desktop" },
  { label: "Widget cover shape", desc: "Its own shape, or the same as Glint", keywords: "mini vinyl circle square rounded album", tab: "mini", id: "setting-mini-shape", only: "desktop" },
  { label: "Widget background", desc: "How much of your desktop shows through", keywords: "mini glass see through transparent opacity blur solid", tab: "mini", id: "setting-mini-background", only: "desktop" },
  { label: "Open the widget when Glint starts", desc: "Instead of opening it yourself", keywords: "mini launch startup reopen", tab: "mini", id: "setting-mini-at-start", only: "desktop" },
  { label: "Keep the widget on top", desc: "Above other windows", keywords: "mini always on top pin", tab: "mini", id: "setting-mini-on-top", only: "desktop" },
  { label: "Lock the widget", desc: "So it isn't moved by accident", keywords: "mini position size move resize", tab: "mini", id: "setting-mini-locked", only: "desktop" },
  { label: "Lyrics timing", desc: "Show all lyrics earlier or later", keywords: "sync offset early late delay fix wrong change words", tab: "lyrics", id: "setting-lyrics-timing" },
  { label: "Lyrics size", desc: "Small, medium or large", keywords: "text font karaoke bigger smaller", tab: "lyrics", id: "setting-lyrics-size" },
  { label: "Lyrics in Latin letters", desc: "Spells out Japanese, Korean, Chinese and more", keywords: "romanized romanised romaji pinyin hangul korean japanese chinese russian greek pronunciation transliteration", tab: "lyrics", id: "setting-romanized-lyrics" },
  { label: "Furigana", desc: "Small kana above the kanji in Japanese lyrics", keywords: "japanese kanji hiragana reading ruby learn pronunciation", tab: "lyrics", id: "setting-furigana" },
  { label: "Translate lyrics", desc: "A translation under each line", keywords: "translation language libretranslate foreign meaning server api key", tab: "lyrics", id: "setting-translate-lyrics" },
  { label: "Translate into", desc: "The language of the translation", keywords: "lyrics translation language", tab: "lyrics", id: "setting-translation-language", near: "setting-translate-lyrics" },
  { label: "Translation server", desc: "The address of a LibreTranslate server", keywords: "lyrics translate libretranslate own api key address", tab: "lyrics", id: "setting-translation-server", near: "setting-translate-lyrics" },
  { label: "Lyrics panel", desc: "Next to the song in Stage and Split Karaoke", keywords: "ambient split karaoke show hide", tab: "lyrics", id: "setting-lyrics-panel" },
  { label: "Dots during instrumental parts", desc: "In intros and breaks", keywords: "lyrics interlude ellipsis", tab: "lyrics", id: "setting-instrumental-dots" },
  { label: "Single lyric line", desc: "The current line in layouts without a lyrics panel", keywords: "lyric line single pill player widget mini", tab: "lyrics", id: "setting-lyric-line" },
  { label: "Light up each word", desc: "Light up each word as it's sung", keywords: "animate lyric line karaoke words", tab: "lyrics", id: "setting-animate-lyric-line", near: "setting-lyric-line" },
  { label: "When nobody sings", desc: "What shows when nobody sings", keywords: "between lyrics gap idle dots equalizer instrumental", tab: "lyrics", id: "setting-lyric-gap-indicator", near: "setting-lyric-line" },
  { label: "Visualizer background", desc: "What moves behind the Ambient player", keywords: "color spectrum wave rings embers starfield neon grid orb effect equalizer eq aurora custom studio layers", tab: "visualizer", id: "setting-background-visualizer" },
  { label: "Visualizer studio", desc: "Build your own from layers", keywords: "custom make create layers templates shapes tunnel colors", tab: "visualizer", id: "setting-visualizer-studio", near: "setting-background-visualizer" },
  { label: "Follow the song's mood", desc: "Calmer in quiet parts and brighter in big ones", keywords: "visualizer background energy intensity", tab: "visualizer", id: "setting-follow-mood", near: "setting-background-visualizer" },
  { label: "React to the music", desc: "Let visualizers hear what's playing", keywords: "visualizer system audio loopback microphone sensitivity sound source", tab: "visualizer", id: "setting-visualizer-audio" },
  { label: "Visualizer frame rate", desc: "30, 60 or as many as your screen shows", keywords: "fps smooth 60 30 battery performance", tab: "visualizer", id: "setting-visualizer-fps" },
  { label: "Follow the beat", desc: "Pulse on each beat", keywords: "visualizer bpm tempo sync pulse rhythm", tab: "visualizer", id: "setting-beat-sync" },
  { label: "Lights that follow the music", desc: "RAM, LED strips and smart bulbs", keywords: "color rgb led strip bulb lamp ram cooler fan motherboard openrgb wled lifx govee philips hue ikea dirigera home assistant matter smart home corsair album colors", tab: "lights", id: "setting-lights", only: "desktop" },
  { label: "Light style", desc: "Calm, beat or spectrum", keywords: "lights calm beat pulse spectrum bands rgb led", tab: "lights", id: "setting-lights-mode", only: "desktop" },
  { label: "Brightness of lights", desc: "How bright they get", keywords: "lights dim limit rgb led", tab: "lights", id: "setting-lights-brightness", only: "desktop" },
  { label: "Lights while music is paused", desc: "Normal, dim or dark", keywords: "idle normal dim dark off rgb led", tab: "lights", id: "setting-lights-idle", only: "desktop" },
  { label: "Full screen", desc: "Hide the status and navigation bars", keywords: "status navigation bars", tab: "system", id: "setting-full-screen", only: "android" },
  { label: "Permissions", desc: "What Glint may use on this phone", keywords: "shizuku allow grant notification access microphone music battery", tab: "system", id: "setting-permissions", only: "android" },
  { label: "Dock mode", desc: "Use a charging phone as a music display", keywords: "screen awake on stand charging landscape brightness do not disturb notifications", tab: "system", id: "setting-dock-mode", only: "android" },
  { label: "Volume of each app", desc: "A mixer through Shizuku", keywords: "shizuku mixer sound output bluetooth codec", tab: "system", id: "setting-app-volume", only: "android" },
  { label: "Check for updates", desc: "See if there's a newer version", keywords: "version upgrade", tab: "system", id: "setting-automatic-updates", only: "desktop" },
  { label: "Check for updates", desc: "See if there's a newer version", keywords: "version upgrade apk github beta dev prerelease get test versions", tab: "system", id: "setting-android-updates", only: "android" },
  { label: "Changelog", desc: "What's new in each version", keywords: "whats what's new release notes version history changes about", tab: "system", id: "setting-changelog" },
  { label: "Get test versions", desc: "New features sooner, with more bugs", keywords: "beta dev prerelease channel early updates", tab: "system", id: "setting-include-dev-prereleases", only: "desktop" },
  { label: "Start with the computer", desc: "Open Glint when you sign in", keywords: "autostart auto start launch startup boot login sign in open automatically", tab: "system", id: "setting-autostart", only: "desktop" },
  { label: "Close to the tray", desc: "Keep running after the window closes", keywords: "background minimize hide keep running quit exit window menu bar", tab: "system", id: "setting-close-to-tray", only: "desktop" },
  { label: "Keyboard shortcuts", desc: "Keys that work in other apps too", keywords: "hotkeys global keys change rebind turn off", tab: "shortcuts", id: "setting-hotkeys", only: "desktop" },
  { label: "All shortcuts", desc: "The full list of keys", keywords: "keyboard keys list help question mark player space", tab: "shortcuts", id: "setting-all-shortcuts", only: "desktop" },
  { label: "Look up credits online", desc: "Who wrote, played and produced a song", keywords: "song credits online internet privacy producer writer composer engineer musicians", tab: "system", id: "setting-online-credits" },
  { label: "Stats for nerds", desc: "Audio quality, BPM and key", keywords: "song details metadata online bpm key tempo codec bitrate fps counter frame rate", tab: "system", id: "setting-nerd-stats" },
  { label: "Save problem report", desc: "Errors that Glint noted, for a bug report", keywords: "bug crash error log logs debug support help send feedback diagnostics not working broken", tab: "system", id: "setting-problem-report" },
  { label: "Music server", desc: "Navidrome, Downtify and other Subsonic servers", keywords: "subsonic opensubsonic downtify navidrome gonic airsonic stream library connect address password api key", tab: "server", id: "setting-music-server", only: "desktop" },
  { label: "Tell the server what I play", desc: "Count plays on your server", keywords: "music server subsonic scrobble plays stats downtify navidrome", tab: "server", id: "setting-music-server-plays", near: "setting-music-server", only: "desktop" },
  { label: "ListenBrainz", desc: "Send what you play to your account", keywords: "scrobble scrobbling last.fm lastfm listening history send plays account token", tab: "sharing", id: "setting-listenbrainz" },
  { label: "Discord status", desc: "Show your song on your profile", keywords: "rich presence rpc listening to profile share activity", tab: "sharing", id: "setting-discord", only: "desktop" },
  { label: "Apps that count", desc: "Leave an app out of Stats, ListenBrainz and Discord", keywords: "ignore exclude block app browser videos youtube chrome history plays privacy incognito private stats", tab: "sharing", id: "setting-counted-apps" },
  { label: "Add your Spotify history", desc: "Bring earlier plays into Stats", keywords: "import extended streaming history endsong zip json past years plays stats data download", tab: "sharing", id: "setting-import-history" },
  { label: "Save a backup", desc: "Settings, playlists and stats in one file", keywords: "export back up copy settings playlists notes stats history file move computer", tab: "backup", id: "setting-backup" },
  { label: "Restore a backup", desc: "Bring back a saved file", keywords: "import load recover settings playlists notes stats history file move computer", tab: "backup", id: "setting-restore" },
  { label: "Weekly backups", desc: "Go back to one that Glint made by itself", keywords: "automatic auto restore lost history recover older date", tab: "backup", id: "setting-weekly-backups", near: "setting-restore" },
  { label: "Copies in a folder of yours", desc: "Weekly backups in a synced folder or on another disk", keywords: "automatic auto backup cloud onedrive dropbox drive usb nas external sync folder", tab: "backup", id: "setting-backup-folder", near: "setting-restore", only: "desktop" },
  { label: "Reset all settings", desc: "Start over, with a way to undo it", keywords: "defaults factory clear everything", tab: "backup", id: "setting-reset-all" },
  { label: "Clear saved lyrics and credits", desc: "Remove what's kept for faster loading", keywords: "cached cache storage delete", tab: "backup", id: "setting-clear-cached-lyrics" },
  { label: "Connection details", desc: "The music source and local server", keywords: "media bridge port server source smtc mpris", tab: "backup", id: "setting-media-bridge" },
  { label: "Spotify Soloist", desc: "Spotify's queue and exact timing", keywords: "queue download connect", tab: "soloist", only: "desktop" },
  { label: "Spotify API key", desc: "The key that Soloist needs", keywords: "soloist", tab: "soloist", id: "setting-soloist-key", only: "desktop" },
  { label: "Connect to Soloist automatically", desc: "Without it, Glint follows whichever app is playing", keywords: "spotify auto", tab: "soloist", id: "setting-auto-connect-to-soloist", only: "desktop" },
  { label: "Start Soloist with Glint", desc: "Without pressing Start", keywords: "auto start launch", tab: "soloist", id: "setting-soloist-auto-start", only: "desktop" },
  { label: "Stream overlay", desc: "The current song in OBS", keywords: "color accent obs widget browser source twitch layout font", tab: "obs", only: "desktop" },
  { label: "Overlay presets", desc: "Saved overlay designs for each scene", keywords: "obs stream save look scene template", tab: "obs", id: "setting-obs-presets", only: "desktop" },
  { label: "Only show the overlay when the song changes", desc: "Hide it the rest of the time", keywords: "obs stream popup now playing seconds hide", tab: "obs", id: "setting-obs-song-change", only: "desktop" },
  { label: "Pulse with the music", desc: "The overlay moves on the beat", keywords: "obs stream overlay beat reactive bounce", tab: "obs", id: "setting-obs-beat", only: "desktop" },
  { label: "Chat commands", desc: "Let chat ask for the current song", keywords: "stream streamer.bot twitch youtube kick bot song command link mix it up sammi firebot stream deck", tab: "chat", id: "setting-chat-commands", only: "desktop" },
  { label: "Song requests", desc: "Let viewers pick songs", keywords: "stream chat viewers queue twitch blocked approve limit", tab: "chat", id: "setting-song-requests", only: "desktop" },
  { label: "Requests for OBS on another computer", desc: "A link for a Browser source there", keywords: "stream song requests queue pair second pc", tab: "chat", id: "setting-requests-other-computer", near: "setting-song-requests", only: "desktop" },
  { label: "Songs played on stream", desc: "A list with times for your description", keywords: "tracklist setlist timestamps description export csv txt history session", tab: "chat", id: "setting-stream-songs", only: "desktop" },
  { label: "Song and cover as files", desc: "now-playing.txt and cover.png in a folder", keywords: "stream obs text source image source file export nowplaying stream deck radio template", tab: "chat", id: "setting-song-files", only: "desktop" },
  { label: "Phone or tablet", desc: "Open Glint in a browser on your Wi-Fi", keywords: "lan address qr code other screens wifi connect", tab: "deskthing", only: "desktop" },
  { label: "TV or wall display", desc: "What's playing, big enough for a room", keywords: "television chromecast fire tv raspberry pi kiosk tablet big screen layout lyrics", tab: "deskthing", id: "setting-tv-layout", only: "desktop" },
  { label: "For slow devices", desc: "Draws less on TVs and older tablets", keywords: "tv light performance raspberry pi lag slow", tab: "deskthing", id: "setting-tv-light", only: "desktop" },
  { label: "Party Jukebox QR", desc: "Guests scan it to add songs from your library", keywords: "tv code guests request songs", tab: "deskthing", id: "setting-tv-jukebox-qr", only: "desktop" },
  { label: "Open on another display", desc: "Fill a connected TV or monitor", keywords: "tv second monitor hdmi projector", tab: "deskthing", id: "setting-tv-display", only: "desktop" },
  { label: "Local server", desc: "Whether other devices can connect", keywords: "port 4190 running taken phone tablet connect connection network", tab: "deskthing", id: "setting-local-server", only: "desktop" },
  { label: "Paired devices", desc: "Remove access, or let a phone approve requests", keywords: "pair code pairing phone tablet remove forget security password access permission approve requests lights remote effects pad remix", tab: "deskthing", id: "setting-paired-devices", only: "desktop" },
  { label: "Allow all devices without pairing", desc: "Skip codes on your network", keywords: "pair code turn off security password network", tab: "deskthing", id: "setting-allow-all-devices", only: "desktop" },
  { label: "OBS on another computer", desc: "A link that pairs a second PC", keywords: "stream overlay pair link second pc", tab: "obs", id: "setting-obs-other-computer", only: "desktop" },
  { label: "Car Thing", desc: "Set Glint up through DeskThing", keywords: "deskthing screen", tab: "deskthing", only: "desktop" },
  { label: "DeskThing preview layout", desc: "See Glint at the Car Thing's size", keywords: "car thing", tab: "deskthing", id: "setting-deskthing-layout", only: "desktop" },
  { label: "Playback buttons in the preview", desc: "Off, because the Car Thing has its own", keywords: "deskthing car thing controls", tab: "deskthing", id: "setting-deskthing-playback-buttons", only: "desktop" },
];

const simple = (text: string) => text.toLowerCase().replace(/colour/g, "color");

/** Settings that contain every word typed, best matches first. */
export function searchSettings(query: string, platform: "android" | "desktop", playsOwnSongs = true, foundParty = false): SettingsEntry[] {
  const words = simple(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const has = (text: string) => words.every((w) => simple(text).includes(w));
  return SETTINGS_INDEX.filter((e) => (foundParty || !e.secret) && (!e.only || e.only === platform) && (playsOwnSongs || !FOR_OWN_SONGS.includes(e.tab)) && has(`${e.label} ${e.desc} ${e.keywords} ${settingsPage(e.tab).name}`)).sort(
    (a, b) => Number(has(b.label)) - Number(has(a.label))
  );
}
