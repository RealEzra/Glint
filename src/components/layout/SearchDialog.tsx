import { type ReactNode, useDeferredValue, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AlarmClock, BarChart3, Bug, Copy, Disc3, ExternalLink, FolderPlus, GraduationCap, Heart, Home, Images, Keyboard, Library, ListEnd, ListMusic, ListPlus, ListStart, type LucideIcon, Maximize2, Mic2, Moon, Pause,
  PencilLine, PictureInPicture2, Play, Repeat, ScrollText, Search, Server, Settings, Share2, Shuffle, SkipBack, SkipForward, StickyNote, Sun, Timer, Tv, Volume2, VolumeX, Wand2, SlidersVertical, Sparkles, Users, CalendarDays, CalendarHeart, CassetteTape, Cat, Map as MapIcon, MessageSquareQuote, TextCursorInput, PartyPopper, PawPrint, Rabbit, Trophy,
} from "lucide-react";
import { useDevPanel } from "@/components/dev/devPanelStore";
import { devEnabled } from "@/lib/dev/devState";
import { effectsWork, practiceName } from "@/lib/effects/available";
import { usePartyStore } from "@/lib/party/partyStore";
import { PET_CHOICES, petsCalled } from "@/lib/party/surprises";
import { toggleParty } from "@/lib/party/toggleParty";
import { LocalCover } from "@/components/library/LocalCover";
import { useTrackFinder } from "@/components/library/useLibrary";
import { useReplay } from "@/components/library/useReplay";
import { useHasCredits } from "@/components/shared/SongCreditsDialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useOwnSound } from "@/hooks/useOwnSound";
import { useEffectsWork } from "@/lib/effects/available";
import { albumKey, byAlbumOrder, normalizeText } from "@/lib/local/libraryIndex";
import type { LocalTrack } from "@/lib/local/types";
import { playFrom } from "@/lib/local/playFrom";
import type { QuizMode } from "@/lib/foryou/quiz";
import { findWords, prepareWords } from "@/lib/lyrics/findWords";
import { allWords, loadWords, readLibraryWords, useWordStore } from "@/lib/lyrics/wordStore";
import { canPlayLocal, isAndroidRuntime, isDemoMode, isMac, isMainWindow } from "@/lib/runtime";
import { revealSoon } from "@/lib/revealSetting";
import { buildSearchIndex, type FoundGroup, matchRank, searchLibrary, searchNamed, type SearchIndex } from "@/lib/search";
import { searchSettings, settingsGroups } from "@/lib/settingsIndex";
import { STARTER_LOOKS } from "@/lib/starterLooks";
import { cn } from "@/lib/utils";
import { canWake } from "@/store/alarmStore";
import { type LibraryPage, type RouteView, showsDark, useAppStore } from "@/store/appStore";
import { useExtrasStore } from "@/store/extrasStore";
import { useLibraryStore } from "@/store/libraryStore";
import { useLookStore } from "@/store/lookStore";
import { nameSongs, useMessageStore } from "@/store/messageStore";
import { canShuffleAndRepeat, usePlayerStore } from "@/store/playerStore";
import { useSearchStore } from "@/store/searchStore";
import { useServerStore } from "@/store/serverStore";
import { type AskedWindow, useWindowStore } from "@/store/windowStore";

const MOST = { songs: 6, words: 5, elsewhere: 3, groups: 4, playlists: 3, commands: 7, looks: 3, settings: 5, recent: 5 };

interface Item {
  id: string;
  name: string;
  detail?: string;
  /** Other words to find it by. */
  words?: string;
  art: ReactNode;
  run: () => void;
  /** For songs, which can also wait for the ones that play. */
  queue?: (where: "next" | "end") => void;
  /** Leaves the keyboard's place to what it opens, instead of giving it back to where it was. */
  moves?: boolean;
}

interface Group {
  name: string;
  items: Item[];
}

const icon = (Icon: LucideIcon) => (
  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary">
    <Icon className="h-4 w-4" />
  </span>
);
const cover = (track: LocalTrack | undefined, round = false) => <LocalCover track={track} className={cn("h-9 w-9 text-sm", round ? "rounded-full" : "list-cover")} />;
const songCount = (n: number) => `${n.toLocaleString()} ${n === 1 ? "song" : "songs"}`;

let cached: { tracks: LocalTrack[]; index: SearchIndex } | null = null;

/** Made when search first needs it, and again only after the library changes. */
function indexOf(tracks: LocalTrack[]): SearchIndex {
  if (cached?.tracks !== tracks) cached = { tracks, index: buildSearchIndex(tracks) };
  return cached.index;
}

/** Only for the exact word, so nobody sees them by accident. Phones have no keys to type them elsewhere. */
function secretActions(word: string): Item[] {
  const { surprises, partyMode } = useAppStore.getState();
  const pets = surprises && petsCalled(word);
  if (pets) {
    const name = pets === "any" ? "Call a pet" : `Call ${PET_CHOICES.find((c) => c.id === pets)!.name}`;
    return [{ id: "pet", name, art: icon(pets === "luna" ? Cat : pets === "bunnies" ? Rabbit : PawPrint), run: () => usePartyStore.getState().callPets(pets) }];
  }
  if (word === "party") return [{ id: "party", name: partyMode ? "End the party" : "Start the party", art: icon(PartyPopper), run: toggleParty }];
  return [];
}

/** Goes to a page. The Ambient player would cover it. */
function go(route: RouteView) {
  const app = useAppStore.getState();
  app.setAmbientOpen(false);
  app.navigate(route);
}
const goLibrary = (page?: LibraryPage) => go({ type: "library", page });

/** Plays the song and carries on with its album. */
function playSong(track: LocalTrack, tracks: LocalTrack[]) {
  const key = albumKey(track);
  const album = key ? tracks.filter((t) => !t.missing && albumKey(t) === key).sort(byAlbumOrder) : [track];
  void usePlayerStore.getState().playLocalTracks(album, { startIndex: Math.max(0, album.indexOf(track)) });
}

/** The same, from the line that was found. */
function playLine(track: LocalTrack, tracks: LocalTrack[], timeMs: number | null) {
  if (timeMs === null) return playSong(track, tracks);
  const key = albumKey(track);
  const album = key ? tracks.filter((t) => !t.missing && albumKey(t) === key).sort(byAlbumOrder) : [track];
  const list = album.includes(track) ? album : [track];
  void playFrom(list, list.indexOf(track), Math.max(0, timeMs - 400));
}

async function queueSong(track: LocalTrack, where: "next" | "end") {
  // With nothing in the queue the song just starts
  if (!(await usePlayerStore.getState().queueLocalTracks([track], where))) return;
  const name = nameSongs([track]);
  useMessageStore.getState().show(where === "next" ? `Playing ${name} next` : `Added ${name} to the queue`);
}

/** The pages and actions that make sense right now. */
function useCommands(onShowShortcuts: () => void): { pages: Item[]; actions: Item[] } {
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const hasTrack = usePlayerStore((s) => s.track !== null);
  const canShuffle = usePlayerStore(canShuffleAndRepeat);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const muted = usePlayerStore((s) => s.volumePercent === 0);
  const dark = useAppStore(showsDark);
  const alwaysDark = useAppStore((s) => s.uiStyle === "hifi");
  const server = useServerStore((s) => s.server?.name);
  const ownSong = usePlayerStore((s) => s.localActive);
  const hasEffects = useEffectsWork();
  const hasCredits = useHasCredits();
  const hasSongs = useLibraryStore((s) => s.tracks.length > 0);
  return useMemo(() => {
    const player = usePlayerStore.getState();
    const app = useAppStore.getState();
    const android = isAndroidRuntime();
    // Once search has closed, so what opens can take the keyboard
    const open = (window: AskedWindow) => globalThis.setTimeout(() => useWindowStore.getState().ask(window));
    const when = (ok: boolean, ...items: Item[]) => (ok ? items : []);
    const pages: Item[] = [
      { id: "home", name: "Home", art: icon(Home), run: () => go({ type: "home" }), moves: true },
      { id: "lyrics", name: "Karaoke", words: "lyrics words sing text", art: icon(Mic2), run: () => go({ type: "lyrics" }), moves: true },
      ...when(canPlayLocal(), { id: "library", name: "Library", words: "songs albums artists music", art: icon(Library), run: () => goLibrary(), moves: true }),
      ...when(canPlayLocal() && Boolean(server), {
        id: "server", name: server ?? "", detail: "Your music server", words: "library music server songs albums", art: icon(Server),
        run: () => goLibrary({ kind: "server", page: { kind: "albums" } }), moves: true,
      }),
      ...when(canPlayLocal(), { id: "foryou", name: "For you", words: "smart dj moments video memories recap mix mixtapes games evenings replay", art: icon(Sparkles), run: () => go({ type: "foryou" }), moves: true }),
      { id: "studio", name: "Studio", words: "meters vu compressor spectrum oscilloscope equalizer rack tape", art: icon(SlidersVertical), run: () => go({ type: "studio" }), moves: true },
      ...(effectsWork() ? [{ id: "decks", name: "Two decks", words: "dj mix turntable crossfader records beatmatch", art: icon(Disc3), run: () => go({ type: "decks" }), moves: true }] : []),
      { id: "jam", name: "Jam", words: "listen together friends party discord share pass the aux score", art: icon(Users), run: () => go({ type: "jam" }), moves: true },
      { id: "stats", name: "Stats", words: "statistics history listening year", art: icon(BarChart3), run: () => go({ type: "stats" }), moves: true },
      { id: "settings", name: "Settings", words: "options preferences", art: icon(Settings), run: () => go({ type: "settings" }), moves: true },
      ...when(!android, { id: "obs", name: "Stream overlay", words: "obs twitch", art: icon(Tv), run: () => go({ type: "obs" }), moves: true }),
    ];
    const forYou = (window: AskedWindow) => () => (go({ type: "foryou" }), open(window));
    const quiz = (mode: QuizMode, name: string, words: string, Icon: LucideIcon): Item => ({ id: `quiz-${mode}`, name, words: `quiz game guess play ${words}`, art: icon(Icon), run: forYou(`quiz-${mode}`), moves: true });
    const games: Item[] = [
      { id: "daily", name: "Song of the day", words: "daily game guess quiz streak", art: icon(CalendarHeart), run: forYou("daily"), moves: true },
      ...when(isMainWindow() || isDemoMode(), quiz("sound", "Guess the song from its sound", "hear second", Volume2)),
      quiz("lyrics", "Guess the song from its lyrics", "words", Mic2),
      quiz("cover", "Guess the album from its cover", "blur art", Images),
      quiz("finish", "Finish the lyric", "next line words", MessageSquareQuote),
      quiz("first", "Which came first?", "year oldest older", CalendarDays),
      quiz("plays", "Which did you play more?", "history often", Trophy),
      quiz("since", "When did it start?", "first heard month history", CalendarHeart),
      { id: "map", name: "Music map", words: "stars sky draw line tempo energy", art: icon(MapIcon), run: forYou("map"), moves: true },
      { id: "crate", name: "Crate digging", words: "records albums never played discover unplayed", art: icon(Disc3), run: forYou("crate"), moves: true },
      { id: "tape", name: "New mixtape", words: "cassette tape create make side a b mixtapes", art: icon(CassetteTape), run: forYou("tape"), moves: true },
    ];
    const actions: Item[] = [
      ...when(hasTrack, { id: "play", name: isPlaying ? "Pause" : "Play", words: "play pause stop resume", art: icon(isPlaying ? Pause : Play), run: () => void player.togglePlay() }),
      ...when(hasTrack, { id: "next", name: "Next song", words: "skip forward", art: icon(SkipForward), run: () => void player.nextTrack() }),
      ...when(hasTrack, { id: "previous", name: "Previous song", words: "back", art: icon(SkipBack), run: () => void player.previousTrack() }),
      ...when(canShuffle, { id: "shuffle", name: shuffle ? "Turn off shuffle" : "Shuffle", words: "random mix", art: icon(Shuffle), run: () => player.toggleShuffle() }),
      { id: "ambient", name: "Open the Ambient player", words: "full screen immersive", art: icon(Maximize2), run: () => app.setAmbientOpen(true), moves: true },
      {
        id: "looks", name: "Change the look", words: "looks theme style design colors", art: icon(Images), moves: true,
        run: () => {
          go({ type: "settings", tab: "appearance" });
          revealSoon("setting-looks");
        },
      },
      ...when(!android || ownSong, { id: "queue", name: "Up next", words: "queue coming songs order", art: icon(ListMusic), run: () => open("queue"), moves: true }),
      ...when(hasEffects, { id: "effects", name: "Effects", words: "sound nightcore slowed reverb echo filter tape stop dj speed pitch quieter vocals", art: icon(Disc3), run: () => open("effects"), moves: true }),
      { id: "sleep", name: "Sleep timer", words: "stop pause after minutes night bed turn off", art: icon(Moon), run: () => open("sleep"), moves: true },
      ...when(devEnabled(), { id: "devtools", name: "Dev tools", words: "logs simulate debug state performance developer", art: icon(Bug), run: () => useDevPanel.getState().setOpen(true) }),
      ...when(canWake(), { id: "alarm", name: "Alarm", words: "wake up morning clock ring snooze sunrise", art: icon(AlarmClock), run: () => open("alarm"), moves: true }),
      { id: "practice", name: practiceName(ownSong), words: ownSong ? "loop repeat part learn slower faster speed pitch key half step" : "practice loop learn verse", art: icon(ownSong ? GraduationCap : Repeat), run: () => open("practice"), moves: true },
      { id: "focus", name: "Focus timer", words: "pomodoro study work break concentrate", art: icon(Timer), run: () => open("focus"), moves: true },
      ...when(hasTrack, { id: "notes", name: "Notes and bookmarks", words: "write remember note bookmark", art: icon(StickyNote), run: () => open("notes"), moves: true }),
      ...when(hasTrack, { id: "edit-lyrics", name: "Change lyrics", words: "wrong lyrics fix edit other version timing", art: icon(PencilLine), run: () => open("lyrics"), moves: true }),
      ...when(hasTrack, { id: "card", name: "Share a lyric card", words: "lyrics picture image quote post", art: icon(Share2), run: () => open("card"), moves: true }),
      ...when(hasCredits, { id: "credits", name: "View credits", words: "who wrote written produced songwriter producer", art: icon(ScrollText), run: () => open("credits"), moves: true }),
      ...when(canPlayLocal(), { id: "playlist", name: "New playlist", words: "create make add playlist", art: icon(ListPlus), run: () => (goLibrary({ kind: "playlists" }), open("playlist")), moves: true }),
      ...when(canPlayLocal(), { id: "smart-playlist", name: "New smart playlist", words: "create make rules automatic", art: icon(Wand2), run: () => (goLibrary({ kind: "playlists" }), open("smartPlaylist")), moves: true }),
      ...when(isMainWindow(), { id: "folder", name: "Add a music folder", words: "add folder import files library", art: icon(FolderPlus), run: () => (goLibrary(), void useLibraryStore.getState().addFolders()), moves: true }),
      ...when(isMainWindow(), { id: "duplicates", name: "Duplicate songs", words: "duplicates copies twice double same hidden hide clean up library", art: icon(Copy), run: () => goLibrary({ kind: "duplicates" }), moves: true }),
      ...when(canPlayLocal() && hasSongs, ...games),
      ...when(hasTrack, { id: "type", name: "Type along", words: "typing game keyboard lyrics words sing", art: icon(Keyboard), run: () => (go({ type: "lyrics" }), open("type")), moves: true }),
      ...when(hasTrack, { id: "catch", name: "Catch the word", words: "game missing word lyrics gap singer karaoke", art: icon(TextCursorInput), run: () => (go({ type: "lyrics" }), open("catch")), moves: true }),
      { id: "year", name: "Year in review", words: "wrapped recap top songs this year", art: icon(Sparkles), run: () => (go({ type: "stats" }), open("year")), moves: true },
      ...when(!android, { id: "widget", name: "Open the mini widget", words: "small window floating", art: icon(PictureInPicture2), run: () => app.setMiniMode(true), moves: true }),
      ...when(hasTrack, { id: "mute", name: muted ? "Unmute" : "Mute", words: "volume sound off silent", art: icon(muted ? VolumeX : Volume2), run: () => player.toggleMute() }),
      ...when(!alwaysDark, { id: "theme", name: dark ? "Switch to light colors" : "Switch to dark colors", words: "dark light mode theme night", art: icon(dark ? Sun : Moon), run: () => app.setTheme(dark ? "light" : "dark") }),
      ...when(!android, { id: "keys", name: "Keyboard shortcuts", words: "keys hotkeys help", art: icon(Keyboard), run: () => window.setTimeout(onShowShortcuts), moves: true }),
    ];
    return { pages, actions };
  }, [isPlaying, hasTrack, canShuffle, shuffle, muted, dark, alwaysDark, server, ownSong, hasEffects, hasCredits, hasSongs, onShowShortcuts]);
}

/** Songs that were played lately and can be played again from here. */
function useRecent(): Item[] {
  const history = useExtrasStore((s) => s.listeningHistory);
  const finder = useTrackFinder();
  const replay = useReplay();
  // Only what's there when search opens, so the list doesn't change under the pointer
  const [recent] = useState(() => {
    const items: Item[] = [];
    const seen = new Set<string>();
    for (let i = history.length - 1; i >= 0 && seen.size < 40 && items.length < MOST.recent; i--) {
      const song = history[i];
      if (seen.has(song.trackId)) continue;
      seen.add(song.trackId);
      const { plays, run } = replay(song);
      if (!plays) continue;
      const saved = song.albumArt ? null : finder.findSong(song.name, song.artist, song.durationMs);
      items.push({
        id: `recent-${song.trackId}`, name: song.name, detail: song.artist, run,
        art: song.albumArt ? <img src={song.albumArt} alt="" className="list-cover h-9 w-9 shrink-0 object-cover" /> : cover(saved ?? undefined),
      });
    }
    return items;
  });
  return recent;
}

/** What to show for a search, or for none yet. */
function useFind(onShowShortcuts: () => void): (typed: string) => Group[] {
  const tracks = useLibraryStore((s) => s.tracks);
  const playlists = useLibraryStore((s) => s.playlists);
  const favorites = useLibraryStore((s) => s.favorites);
  const savedLooks = useAppStore((s) => s.looks);
  const finder = useTrackFinder();
  const { pages, actions } = useCommands(onShowShortcuts);
  const recent = useRecent();

  // Lyrics are only read once someone searches. Songs that are found meanwhile show up by themselves.
  const wordsVersion = useWordStore((s) => s.version);
  useEffect(() => {
    if (!canPlayLocal()) return;
    let closed = false;
    void loadWords()
      .then(() => prepareWords(allWords(), () => new Promise((done) => (window.requestIdleCallback ?? setTimeout)(() => done(null))), () => closed))
      .then(() => readLibraryWords(useLibraryStore.getState().tracks));
    return () => void (closed = true);
  }, []);
  const replay = useReplay();
  // It's another function each time, and the results needn't be made again for that
  const latestReplay = useRef(replay);
  useEffect(() => void (latestReplay.current = replay));

  const playsOwnSongs = useOwnSound();
  const foundParty = useAppStore((s) => s.partyFound);
  return useMemo(() => {
    const platform = isAndroidRuntime() ? "android" : "desktop";
    const library = canPlayLocal() ? tracks : [];
    const lists: Item[] = !canPlayLocal() ? [] : [
      { id: "favorites", name: "Favorites", detail: songCount(favorites.length), words: "liked loved hearts", art: icon(Heart), run: () => goLibrary({ kind: "playlist", id: null }), moves: true },
      ...playlists.map((p): Item => {
        const first = p.tracks[0] && finder.find(p.tracks[0]);
        return {
          id: p.id, name: p.name, detail: p.rules ? "Smart playlist" : songCount(p.tracks.length), moves: true,
          art: first ? cover(first) : icon(ListMusic), run: () => goLibrary({ kind: "playlist", id: p.id }),
        };
      }),
    ];
    const looks = [...savedLooks, ...STARTER_LOOKS].map((look): Item => ({
      id: look.id, name: look.name, detail: "Try this look", words: "look theme style", art: icon(Wand2), moves: true,
      run: () => useLookStore.getState().tryLook(look),
    }));
    const settingsPages = settingsGroups(platform, playsOwnSongs).flatMap((g) => g.pages).map((p): Item => ({
      id: `page-${p.id}`, name: p.name, detail: p.desc, art: icon(Settings), run: () => go({ type: "settings", tab: p.id }), moves: true,
    }));
    const settings = (typed: string): Item[] => {
      const found = searchNamed(settingsPages, typed, MOST.settings);
      const entries = searchSettings(typed, platform, playsOwnSongs, foundParty).filter((e) => !found.some((p) => p.name === e.label));
      return [
        ...found,
        ...entries.map((e): Item => ({
          id: `${e.tab}-${e.id ?? e.label}`, name: e.label, detail: e.desc, art: icon(Settings), moves: true,
          run: () => {
            go({ type: "settings", tab: e.tab });
            if (e.id) revealSoon(e.id, { near: e.near });
          },
        })),
      ].slice(0, MOST.settings);
    };
    const group = (g: FoundGroup, kind: "album" | "artist"): Item => ({
      id: `${kind}-${g.key}`, name: g.name, detail: kind === "album" ? g.detail : songCount(g.songs), moves: true,
      art: cover(g.track, kind === "artist"), run: () => goLibrary({ kind, key: g.key }),
    });

    return (typed) => {
      const query = normalizeText(typed).trim();
      if (!query) {
        const suggested = ["play", "ambient", "looks", "shuffle", "widget"].flatMap((id) => actions.filter((a) => a.id === id));
        return [{ name: "Played lately", items: recent }, { name: "Suggestions", items: suggested }].filter((g) => g.items.length > 0);
      }
      const found = searchLibrary(indexOf(library), typed, MOST);
      const inLibrary = (song: { title: string; artist: string; durationMs: number }) => {
        const track = finder.findSong(song.title, song.artist, song.durationMs);
        return track && !track.missing ? track : null;
      };
      const sungBy = library.length === 0 ? [] : findWords(allWords(), typed, MOST.words + found.songs.length, (song) => inLibrary(song) !== null);
      const sung = sungBy.flatMap(({ song, line, timeMs }): Item[] => {
        const track = inLibrary(song);
        if (!track || found.songs.includes(track)) return [];
        return [{ id: `words-${track.path}`, name: track.title, detail: `“${line}” · ${track.artist}`, art: cover(track), run: () => playLine(track, tracks, timeMs), queue: (where) => void queueSong(track, where) }];
      }).slice(0, MOST.words);
      // "What was that song?" can also be about one that another app played
      const elsewhere = sungBy.length > 0 ? [] : findWords(allWords(), typed, MOST.elsewhere, (song) => inLibrary(song) === null).map(({ song, line }): Item => ({
        id: `heard-${song.key}`, name: song.title, detail: `“${line}” · ${song.artist}`, art: icon(ExternalLink),
        run: () => latestReplay.current({ ...song, trackId: "", name: song.title }).run(),
      }));
      const groups: Group[] = [
        { name: "Songs", items: found.songs.map((t) => ({ id: `song-${t.path}`, name: t.title, detail: [t.artist, t.album].filter(Boolean).join(" · "), art: cover(t), run: () => playSong(t, tracks), queue: t.missing ? undefined : (where) => void queueSong(t, where) })) },
        { name: "Albums", items: found.albums.map((a) => group(a, "album")) },
        { name: "Artists", items: found.artists.map((a) => group(a, "artist")) },
        { name: "In the lyrics", items: sung },
        { name: "In songs you heard elsewhere", items: elsewhere },
        { name: "Playlists", items: searchNamed(lists, typed, MOST.playlists) },
        { name: "Pages", items: searchNamed(pages, typed, MOST.commands) },
        { name: "Actions", items: [...secretActions(query), ...searchNamed(actions, typed, MOST.commands)] },
        { name: "Looks", items: searchNamed(looks, typed, MOST.looks) },
        { name: "Settings", items: settings(typed) },
      ];
      // The group with the closest name goes first, so Enter does what was meant
      const rank = (g: Group) => matchRank(normalizeText(g.items[0].name), query);
      return groups.filter((g) => g.items.length > 0).sort((a, b) => rank(a) - rank(b));
    };
  }, [tracks, playlists, favorites, savedLooks, finder, pages, actions, recent, playsOwnSongs, foundParty, wordsVersion]);
}

const QUEUE_BUTTONS = [
  { where: "next", name: "Play next", keys: "Shift+Enter", Icon: ListStart },
  { where: "end", name: "Add to queue", keys: isMac() ? "⌘Enter" : "Ctrl+Enter", Icon: ListEnd },
] as const;

function SearchBox({ onRun, onShowShortcuts }: { onRun: (item: Item) => void; onShowShortcuts: () => void }) {
  const listId = useId();
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const find = useFind(onShowShortcuts);
  // Typing never waits for the results
  const shown = useDeferredValue(query);
  const groups = useMemo(() => find(shown), [find, shown]);
  const items = groups.flatMap((g) => g.items);
  const active = Math.min(at, items.length - 1);
  const optionId = (i: number) => `${listId}-${i}`;
  const list = useRef<HTMLDivElement | null>(null);

  const move = (to: number) => {
    const next = (to + items.length) % items.length;
    setAt(next);
    // Also shows the group's name above its first result
    const option = document.getElementById(optionId(next));
    if (next === 0) list.current?.scrollTo({ top: 0 });
    else option?.scrollIntoView({ block: "nearest" });
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      // Enter can come before the results for the last letter
      const item = shown === query ? items[active] : find(query)[0]?.items[0];
      const where = e.shiftKey ? "next" : e.ctrlKey || e.metaKey ? "end" : null;
      if (where && item?.queue) item.queue(where);
      else if (item) onRun(item);
    } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && items.length > 0) {
      e.preventDefault();
      move(active + (e.key === "ArrowDown" ? 1 : -1));
    }
  };
  useEffect(() => {
    list.current?.scrollTo({ top: 0 });
  }, [shown]);

  let index = 0;
  return (
    <>
      <div className="flex h-14 shrink-0 items-center gap-3 border-b px-4 pr-14">
        <Search aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
        <input
          autoFocus
          role="combobox"
          aria-label="Search Glint"
          aria-expanded={items.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={items[active] ? optionId(active) : undefined}
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="go"
          placeholder={canPlayLocal() ? "Search songs, lyrics, pages and settings" : "Search pages and settings"}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setAt(0);
          }}
          onKeyDown={onKeyDown}
          className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
        />
      </div>
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
        <div id={listId} role="listbox" aria-label="Results">
          {groups.map((group) => (
            <div key={group.name} role="group" aria-label={group.name} className="pb-1.5">
              <div aria-hidden className="px-2.5 pb-1 pt-1.5 text-xs font-semibold text-muted-foreground">{group.name}</div>
              {group.items.map((item) => {
                const i = index++;
                return (
                  <div
                    key={item.id}
                    id={optionId(i)}
                    role="option"
                    aria-selected={i === active}
                    // The text field keeps focus
                    onMouseDown={(e) => e.preventDefault()}
                    onPointerMove={() => i !== active && setAt(i)}
                    onClick={() => onRun(item)}
                    className={cn("flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-1.5", i === active && "bg-accent text-accent-foreground")}
                  >
                    {item.art}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{item.name}</span>
                      {item.detail && <span className="block truncate text-xs text-muted-foreground">{item.detail}</span>}
                    </span>
                    {item.queue && (
                      // The keyboard has its own keys for these, so they aren't in the way of the results
                      <span aria-hidden className={cn("flex shrink-0", i !== active && "pointer-fine:hidden")}>
                        {QUEUE_BUTTONS.map(({ where, name, keys, Icon }) => (
                          <Button
                            key={where}
                            tabIndex={-1}
                            variant="ghost"
                            size="icon-sm"
                            className="rounded-full pointer-coarse:h-10 pointer-coarse:w-10"
                            title={`${name} (${keys})`}
                            onClick={(e) => {
                              e.stopPropagation();
                              item.queue?.(where);
                            }}
                          >
                            <Icon />
                          </Button>
                        ))}
                      </span>
                    )}
                    {i === active && <kbd aria-hidden className="hidden shrink-0 font-sans text-xs text-muted-foreground sm:block">Enter</kbd>}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <p role="status" className={cn("text-center text-sm text-muted-foreground", items.length === 0 && "py-10")}>
          {items.length === 0 && `Nothing matches “${shown.trim()}”.`}
        </p>
      </div>
    </>
  );
}

/** Finds songs, pages, settings and actions from anywhere. */
export function SearchDialog({ onShowShortcuts }: { onShowShortcuts: () => void }) {
  const { open, setOpen } = useSearchStore();
  const moved = useRef(false);
  const run = (item: Item) => {
    moved.current = Boolean(item.moves);
    setOpen(false);
    item.run();
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        onCloseAutoFocus={(e) => {
          if (!moved.current) return;
          moved.current = false;
          e.preventDefault();
          // Unless what was opened has taken it already, the keyboard starts at the page
          if (document.activeElement === document.body) document.getElementById("content")?.focus({ preventScroll: true });
        }}
        className="flex max-h-[min(34rem,76dvh)] max-w-xl flex-col gap-0 overflow-hidden p-0 sm:top-[12dvh] sm:translate-y-0 max-sm:h-[min(38rem,calc(100dvh-4rem-var(--keyboard-inset,0px)))] max-sm:pb-[var(--safe-bottom,0px)]"
      >
        <DialogTitle className="sr-only">Search Glint</DialogTitle>
        <DialogDescription className="sr-only">Use the up and down arrows to choose a result, and Enter to play or open it. Shift and Enter plays a song next, and {isMac() ? "Command" : "Control"} and Enter adds it to the queue.</DialogDescription>
        <SearchBox onRun={run} onShowShortcuts={onShowShortcuts} />
      </DialogContent>
    </Dialog>
  );
}

/** Opens search. Looks like a search field where there's room, and is only an icon where there isn't. */
export function SearchButton() {
  const setOpen = useSearchStore((s) => s.setOpen);
  const keys = isMac() ? "⌘K" : "Ctrl+K";
  return (
    <button
      type="button"
      aria-label="Search songs, pages and settings"
      aria-keyshortcuts={isMac() ? "Meta+K" : "Control+K"}
      onClick={() => setOpen(true)}
      className="flex h-8 w-8 cursor-pointer items-center justify-center gap-2 rounded-lg text-sm text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-10 pointer-coarse:w-10 md:w-full md:max-w-sm md:justify-start md:border md:border-border md:bg-card/40 md:px-3 pointer-coarse:md:h-8 pointer-coarse:md:w-full"
    >
      <Search className="h-4 w-4 shrink-0" />
      <span className="hidden min-w-0 flex-1 truncate text-left md:block">Search</span>
      <kbd className="hidden shrink-0 font-sans text-xs md:block">{isAndroidRuntime() ? "" : keys}</kbd>
    </button>
  );
}
