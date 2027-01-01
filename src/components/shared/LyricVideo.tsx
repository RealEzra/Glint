import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Clapperboard, Share2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cardFileName } from "@/lib/lyrics/lyricCard";
import { makePainter, planVideo, VIDEO, type VideoLook } from "@/lib/lyrics/lyricVideo";
import type { TimelineItem } from "@/lib/lyrics/timeline";
import { useReducedMotion } from "@/lib/motion";
import { isAndroidRuntime } from "@/lib/runtime";
import { canShareFile, saveFile, shareFile } from "@/lib/saveFile";
import { encodeVideo, videoConfig } from "@/lib/video/encode";
import { useMessageStore } from "@/store/messageStore";

/** The preview is drawn at half the size. */
const PREVIEW = 1 / 2;

/** How this browser makes videos, or null when it can't. The Android app can't save them. */
export function useVideoConfig(wanted: boolean): VideoEncoderConfig | null {
  const [config, setConfig] = useState<VideoEncoderConfig | null>(null);
  useEffect(() => {
    if (!wanted || isAndroidRuntime()) return;
    let here = true;
    void videoConfig(VIDEO).then((found) => here && setConfig(found));
    return () => void (here = false);
  }, [wanted]);
  return config;
}

/** Null while it loads and when there's none, or when it's from a place that doesn't let pages use it. */
function useCover(url: string | null | undefined): HTMLImageElement | null {
  const [cover, setCover] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    setCover(null);
    if (!url) return;
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => setCover(image);
    image.src = url;
    return () => void (image.onload = null);
  }, [url]);
  return cover;
}

interface LyricVideoProps {
  config: VideoEncoderConfig;
  items: readonly TimelineItem[];
  song: { title: string; artist: string; coverUrl?: string | null };
  look: VideoLook;
  /** The choice of colors, beside the buttons. */
  children: ReactNode;
}

/** The chosen lines as a short video without sound: a preview, and the way to save it. */
export function LyricVideo({ config, items, song, look, children }: LyricVideoProps) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const reduced = useReducedMotion();
  const cover = useCover(song.coverUrl);
  const { title, artist } = song;
  // The lines come as a new list each time the dialog draws
  const key = JSON.stringify(items);
  const plan = useMemo(() => {
    const lines = JSON.parse(key) as TimelineItem[];
    return lines.length > 0 ? planVideo(lines) : null;
  }, [key]);
  const [made, setMade] = useState<number | null>(null);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  const busy = made !== null;
  const [canShare] = useState(() => canShareFile("lyrics.mp4", "video/mp4"));

  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx || !plan) return;
    ctx.setTransform(PREVIEW, 0, 0, PREVIEW, 0, 0);
    const paint = makePainter(ctx, plan, { title, artist, cover }, look);
    // Someone who wants less motion sees how it ends
    if (reduced || busy) return paint(plan.lengthMs);
    let frame = 0;
    let start = -1;
    const draw = (now: number) => {
      if (start < 0) start = now;
      paint((now - start) % plan.lengthMs);
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [plan, title, artist, cover, look, reduced, busy]);

  const make = async (use: (video: Blob, name: string) => Promise<string | null>, problem: string) => {
    const picture = document.createElement("canvas");
    picture.width = VIDEO.width;
    picture.height = VIDEO.height;
    const ctx = picture.getContext("2d", { alpha: false });
    if (!plan || !ctx) return;
    const { signal } = (stop.current = new AbortController());
    setMade(0);
    try {
      const paint = makePainter(ctx, plan, { title, artist, cover }, look);
      const draw = (atMs: number) => (paint(atMs), picture);
      const video = await encodeVideo(config, VIDEO, plan.lengthMs / 1000, draw, signal, setMade);
      const done = await use(video, cardFileName(title, "mp4"));
      if (done) useMessageStore.getState().show(done);
    } catch (err) {
      if (signal.aborted) return;
      console.warn("Lyric video failed:", err);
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
    <div className="flex flex-col justify-between gap-3">
      <div className="relative mx-auto aspect-9/16 h-[min(26rem,52vh)] overflow-hidden rounded-2xl shadow-xl" style={{ background: `linear-gradient(135deg, ${look.bg[0]}, ${look.bg[1]})` }}>
        {plan ? (
          <canvas ref={canvas} role="img" aria-label="Preview of the video" width={VIDEO.width * PREVIEW} height={VIDEO.height * PREVIEW} className="h-full w-full" />
        ) : (
          <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-white/60">Select 1–4 lines to see them here.</p>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {children}
        <div className="flex flex-wrap items-center gap-1.5">
          {busy ? (
            <>
              <p role="status" className="text-xs tabular-nums text-muted-foreground">Making the video… <span aria-hidden>{Math.round((made ?? 0) * 100)}%</span></p>
              <Button size="sm" variant="secondary" onClick={cancel}><X className="h-3.5 w-3.5" /> Stop</Button>
            </>
          ) : (
            <>
              {canShare && (
                <Button size="sm" variant="secondary" disabled={!plan} onClick={() => void make(async (video, name) => (await shareFile(name, video), null), "Sharing didn't work. Save the video instead.")}>
                  <Share2 className="h-3.5 w-3.5" /> Share
                </Button>
              )}
              <Button size="sm" disabled={!plan} onClick={() => void make(async (video, name) => ((await saveFile(name, video)) ? "Lyric video saved" : null), "The video wasn't saved. Try again, or another folder.")}>
                <Clapperboard className="h-3.5 w-3.5" /> Save video
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
