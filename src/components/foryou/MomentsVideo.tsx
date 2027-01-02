import { useEffect, useMemo, useRef, useState } from "react";
import { Clapperboard, Share2, X } from "lucide-react";
import { LocalCover } from "@/components/library/LocalCover";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { Moment } from "@/lib/foryou/moments";
import { addSound, makeMomentsPainter, type MomentPicture, MOST_IN_VIDEO, planMoments, soundBars } from "@/lib/foryou/momentsVideo";
import { loadSharpCover } from "@/lib/local/covers";
import { canMeasure, readSongFile } from "@/lib/local/measureSong";
import type { LocalTrack } from "@/lib/local/types";
import { VIDEO } from "@/lib/lyrics/lyricVideo";
import { useReducedMotion } from "@/lib/motion";
import { canShareFile, saveFile, shareFile } from "@/lib/saveFile";
import { cn, formatDuration } from "@/lib/utils";
import { encodeVideo } from "@/lib/video/encode";
import { canEncodeSound, encodeSound, SOUND_RATE, type Stereo } from "@/lib/video/sound";
import { useMessageStore } from "@/store/messageStore";

const PREVIEW = 1 / 2;
const FILE = "glint_moments.mp4";
/** Mostly still pictures don't need more, and a longer video has to fit in memory. */
const BITRATE = 5_000_000;
/** The part of the work that reading the songs is. */
const READING = 0.25;
/** Most people post a few. */
const FIRST_CHOSEN = 4;

interface Song {
  moment: Moment;
  track: LocalTrack;
}

/** Songs whose file can be read here. */
export const canFilm = ({ track }: Pick<Song, "track">) => canMeasure(track);

async function loadImage(track: LocalTrack): Promise<HTMLImageElement | null> {
  const url = await loadSharpCover(track).catch(() => null);
  if (!url) return null;
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.src = url;
  return image.decode().then(() => image, () => null);
}

const pictureOf = ({ moment }: Song, cover: HTMLImageElement | null, bars: number[] | null = null): MomentPicture => ({
  title: moment.title, artist: moment.artist, note: moment.note, cover, bars,
});

/** Choose moments, see how it looks, and save them as one video with their music. */
export function MomentsVideo({ songs, config, title = "Moments as a video", firstChosen = FIRST_CHOSEN, onClose }: { songs: Song[]; config: VideoEncoderConfig; title?: string; firstChosen?: number; onClose: () => void }) {
  const [chosen, setChosen] = useState<string[]>(() => songs.slice(0, firstChosen).map((s) => s.moment.id));
  const [covers, setCovers] = useState<ReadonlyMap<string, HTMLImageElement | null>>(new Map());
  const [hasSound, setHasSound] = useState<boolean | null>(null);
  const [made, setMade] = useState<number | null>(null);
  const [canShare] = useState(() => canShareFile(FILE, "video/mp4"));
  const reduced = useReducedMotion();
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const stop = useRef<AbortController | null>(null);
  const busy = made !== null;
  const picked = useMemo(() => chosen.flatMap((id) => songs.find((s) => s.moment.id === id) ?? []), [chosen, songs]);
  const plan = useMemo(() => planMoments(picked.map((s) => s.moment)), [picked]);

  useEffect(() => () => stop.current?.abort(), []);
  useEffect(() => void canEncodeSound().then(setHasSound), []);
  useEffect(() => {
    let here = true;
    for (const { moment, track } of picked) {
      if (!covers.has(moment.id)) void loadImage(track).then((image) => here && setCovers((all) => new Map(all).set(moment.id, image)));
    }
    return () => void (here = false);
    // `covers` only says what's there already
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked]);

  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx || picked.length === 0) return;
    ctx.setTransform(PREVIEW, 0, 0, PREVIEW, 0, 0);
    const paint = makeMomentsPainter(ctx, plan.parts, picked.map((s) => pictureOf(s, covers.get(s.moment.id) ?? null)));
    if (reduced || busy) return paint(0);
    let frame = 0;
    let start = -1;
    const draw = (now: number) => {
      if (start < 0) start = now;
      paint((now - start) % plan.lengthMs);
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [picked, plan, covers, reduced, busy]);

  const toggle = (id: string) => setChosen((all) => (all.includes(id) ? all.filter((x) => x !== id) : all.length < MOST_IN_VIDEO ? [...all, id] : all));

  const make = async (use: (video: Blob) => Promise<string | null>, problem: string) => {
    const picture = document.createElement("canvas");
    picture.width = VIDEO.width;
    picture.height = VIDEO.height;
    const ctx = picture.getContext("2d", { alpha: false });
    if (!ctx || picked.length === 0) return;
    const { signal } = (stop.current = new AbortController());
    setMade(0);
    try {
      const length = Math.round((plan.lengthMs / 1000) * SOUND_RATE);
      const sides: Stereo = [new Float32Array(length), new Float32Array(length)];
      const pictures: MomentPicture[] = [];
      // One at a time, or several whole songs would be in memory at once
      for (const [i, song] of picked.entries()) {
        const sound = await new OfflineAudioContext(2, 1, SOUND_RATE).decodeAudioData(await readSongFile(song.track));
        signal.throwIfAborted();
        const heard = Array.from({ length: Math.min(2, sound.numberOfChannels) }, (_, side) => sound.getChannelData(side));
        addSound(sides, heard, plan.parts[i], SOUND_RATE);
        pictures.push(pictureOf(song, covers.get(song.moment.id) ?? (await loadImage(song.track)), soundBars(heard, plan.parts[i], SOUND_RATE)));
        setMade(((i + 1) / picked.length) * READING);
      }
      const sound = hasSound ? await encodeSound(sides, signal) : undefined;
      const paint = makeMomentsPainter(ctx, plan.parts, pictures);
      const draw = (atMs: number) => (paint(atMs), picture);
      const video = await encodeVideo({ ...config, bitrate: BITRATE }, VIDEO, plan.lengthMs / 1000, draw, signal, (part) => setMade(READING + part * (1 - READING)), sound);
      const done = await use(video);
      if (done) useMessageStore.getState().show(done);
    } catch (err) {
      if (signal.aborted) return;
      console.warn("Moments video failed:", err);
      useMessageStore.getState().showError(problem);
    } finally {
      if (!signal.aborted) setMade(null);
    }
  };
  const cancel = () => {
    stop.current?.abort();
    setMade(null);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className={cn("max-w-2xl", busy && "[&>button:last-child]:hidden")}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {hasSound === false ? "Your moments one after another. This computer can't put sound into a video, so it will be silent." : "Your moments one after another, with their music."}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="min-w-0 space-y-2">
            <p className="text-sm text-muted-foreground">{chosen.length} of up to {MOST_IN_VIDEO}, {formatDuration(plan.lengthMs)} long</p>
            <ul className="-m-1 max-h-[min(24rem,50vh)] space-y-1 overflow-y-auto p-1">
              {songs.map(({ moment, track }) => {
                const at = chosen.indexOf(moment.id);
                return (
                  <li key={moment.id}>
                    <button
                      type="button"
                      aria-pressed={at >= 0}
                      disabled={busy || (at < 0 && chosen.length >= MOST_IN_VIDEO)}
                      onClick={() => toggle(moment.id)}
                      className={cn("flex w-full cursor-pointer items-center gap-3 rounded-xl p-2 text-left transition-colors disabled:cursor-default disabled:opacity-60", at >= 0 ? "bg-primary/15" : "hover:bg-accent")}
                    >
                      <LocalCover track={track} className="h-10 w-10" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{moment.title}</span>
                        <span className="block truncate text-xs text-muted-foreground">{moment.note || moment.artist}</span>
                      </span>
                      <span aria-hidden className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold tabular-nums", at >= 0 && "border-primary bg-primary text-primary-foreground")}>{at >= 0 && at + 1}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
          <div className="relative mx-auto aspect-9/16 h-[min(28rem,54vh)] overflow-hidden rounded-2xl bg-muted shadow-xl">
            {picked.length > 0 ? (
              <canvas ref={canvas} role="img" aria-label="Preview of the video, without sound" width={VIDEO.width * PREVIEW} height={VIDEO.height * PREVIEW} className="h-full w-full" />
            ) : (
              <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-muted-foreground">Choose the moments to put in it.</p>
            )}
          </div>
        </div>
        <div className="flex min-h-9 flex-wrap items-center justify-end gap-2">
          {busy ? (
            <>
              <p role="status" className="text-sm tabular-nums text-muted-foreground">Making the video… <span aria-hidden>{Math.round(made * 100)}%</span></p>
              <Button size="sm" variant="secondary" onClick={cancel}><X /> Stop</Button>
            </>
          ) : (
            <>
              {canShare && (
                <Button size="sm" variant="secondary" disabled={picked.length === 0 || hasSound === null} onClick={() => void make(async (video) => (await shareFile(FILE, video), null), "Sharing didn't work. Save the video instead.")}>
                  <Share2 /> Share
                </Button>
              )}
              <Button size="sm" disabled={picked.length === 0 || hasSound === null} onClick={() => void make(async (video) => ((await saveFile(FILE, video)) ? "Video saved" : null), "The video wasn't saved. One of the songs may not be readable, or try another folder.")}>
                <Clapperboard /> Save video
              </Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
