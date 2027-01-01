import { create } from "zustand";
import { findSharpCover } from "@/hooks/useSharpCover";
import { invoke } from "@/lib/native";
import { songText } from "@/lib/stream/songText";
import { type CompanionTrack, usePlayerStore } from "@/store/playerStore";

/** The app keeps these itself, since it's the one that writes in the folder. They aren't in backups: a folder belongs to one computer. */
export interface NowPlayingSettings {
  on: boolean;
  /** Empty until one is picked. */
  folder: string;
  template: string;
  keepLast: boolean;
}

interface NowPlayingFilesStore {
  settings: NowPlayingSettings | null;
  /** Why the files aren't up to date. */
  problem: string;
  /** Files in the folder that was just picked, which Glint would replace. */
  replaces: string[];
  load: () => Promise<void>;
  change: (patch: Partial<Omit<NowPlayingSettings, "folder">>) => Promise<void>;
  pickFolder: () => Promise<void>;
  /** The answer to `replaces`. */
  useFolder: (yes: boolean) => Promise<void>;
}

const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const useNowPlayingFiles = create<NowPlayingFilesStore>((set, get) => {
  let changes = 0;
  return {
    settings: null,
    problem: "",
    replaces: [],
    load: async () => {
      if (get().settings) return;
      try {
        set({ settings: await invoke<NowPlayingSettings>("get_now_playing_files") });
      } catch (e) {
        set({ problem: why(e) });
      }
    },
    change: async (patch) => {
      const before = get().settings;
      if (!before) return;
      const wanted = { ...before, ...patch };
      const mine = ++changes;
      set({ settings: wanted, problem: "" });
      try {
        const { on, template, keepLast } = wanted;
        const settings = await invoke<NowPlayingSettings>("set_now_playing_files", { on, template, keepLast });
        // Someone can have typed more meanwhile
        if (mine === changes) set({ settings });
      } catch (e) {
        if (mine === changes) set({ settings: before, problem: why(e) });
      }
    },
    pickFolder: async () => {
      try {
        const picked = await invoke<{ settings: NowPlayingSettings; replaces: string[] } | null>("pick_now_playing_folder");
        if (picked) set({ ...picked, problem: "" });
      } catch (e) {
        set({ problem: why(e) });
      }
    },
    useFolder: async (yes) => {
      set({ replaces: [] });
      if (!yes) return;
      try {
        set({ settings: await invoke<NowPlayingSettings>("use_now_playing_folder"), problem: "" });
      } catch (e) {
        set({ problem: why(e) });
      }
    },
  };
});

/** Every cover has this size, so a picture source in OBS doesn't jump. */
const COVER_SIZE = 600;

/** The picture as the base64 of a square PNG, cut like covers in Glint. Null when it can't be used. */
export async function drawCover(url: string): Promise<string | null> {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = url;
  try {
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = COVER_SIZE;
    const ctx = canvas.getContext("2d");
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    if (!ctx || !side) return null;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, COVER_SIZE, COVER_SIZE);
    return canvas.toDataURL("image/png").split(",")[1] ?? null;
  } catch {
    return null;
  }
}

async function coverOf(track: CompanionTrack): Promise<string | null> {
  if (!track.coverUrl) return null;
  const sharp = await findSharpCover(track.queueUid, track.coverUrl).catch(() => null);
  return (sharp && (await drawCover(sharp))) || drawCover(track.coverUrl);
}

/** Songs that are skipped sooner than this don't get into the files. */
const SONG_MS = 500;
/** Players stop for a moment between songs, which shouldn't empty the files. */
const QUIET_MS = 2000;

type Shown = { track: CompanionTrack | null; isPlaying: boolean };

const keyOf = ({ track, isPlaying }: Shown, { on, folder, template, keepLast }: NowPlayingSettings) =>
  !on
    ? ""
    : JSON.stringify([folder, keepLast, ...(track?.title.trim() && isPlaying ? [template, track.title, track.artist, track.album, track.coverUrl] : [])]);

/** Keeps the files in step with the player until it's stopped. */
export function writeNowPlayingFiles(cover: (track: CompanionTrack) => Promise<string | null> = coverOf): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let wanted = "";
  let written = "";
  let work = Promise.resolve();

  const write = async (key: string) => {
    const { track, isPlaying } = usePlayerStore.getState();
    const { settings } = useNowPlayingFiles.getState();
    if (key !== wanted || !settings) return;
    const song = isPlaying && track?.title.trim() ? track : null;
    const picture = song && (await cover(song));
    // Another song started while the cover was drawn
    if (key !== wanted) return;
    try {
      await invoke("write_now_playing", { text: song && songText(settings.template, song), cover: picture });
      written = key;
      if (useNowPlayingFiles.getState().problem) useNowPlayingFiles.setState({ problem: "" });
    } catch (e) {
      useNowPlayingFiles.setState({ problem: why(e) });
    }
  };
  const look = () => {
    const { settings } = useNowPlayingFiles.getState();
    const player = usePlayerStore.getState();
    const key = settings ? keyOf(player, settings) : "";
    if (key === wanted) return;
    wanted = key;
    clearTimeout(timer);
    if (!key || key === written) {
      // The app empties the files itself when this is turned off
      if (!key) written = "";
      return;
    }
    timer = setTimeout(() => void (work = work.then(() => write(key))), player.isPlaying && player.track ? SONG_MS : QUIET_MS);
  };
  look();
  const stops = [usePlayerStore.subscribe(look), useNowPlayingFiles.subscribe(look)];
  return () => {
    for (const stop of stops) stop();
    clearTimeout(timer);
    wanted = "";
  };
}
