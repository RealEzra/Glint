import { type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { setInterlude } from "@/lib/lyrics/interlude";
import type { LyricLine } from "@/lib/lyrics/lrclib";
import { lyricsPosition } from "@/lib/lyrics/tapTiming";
import { isJump, itemAt, itemProgress, longBreaks, type TimelineItem } from "@/lib/lyrics/timeline";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

/** Words fill 30 times a second on phones, which looks the same and takes a third less work. */
const MIN_STEP_MS = typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent) ? 1000 / 30 - 3 : 0;
const HIDDEN_MS = 250;

/** Where the song is now, without the timing for all songs. */
function positionNow(): number {
  const state = usePlayerStore.getState();
  return Math.min(state.track?.durationMs || 600_000, lyricsPosition(state, 0, Date.now()));
}

/**
 * Follows the song through its lyrics. Gives the current item and writes --line-progress on `item`, without rendering
 * in between. It also follows seeking while paused and dragging along the seek bar.
 */
export function useLyricClock(
  timeline: TimelineItem[],
  lines: LyricLine[],
  item: RefObject<HTMLElement | null>,
  onItem?: (item: TimelineItem) => void,
  /** Hidden lyrics only look now and then. Overlays still get their lines from here. */
  visible = true
): number {
  const trackId = usePlayerStore((s) => s.track?.id);
  const durationMs = usePlayerStore((s) => s.track?.durationMs ?? 0);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const offsetMs = useAppStore((s) => s.lyricsOffsetMs);
  const breaks = useMemo(() => longBreaks(lines, durationMs), [lines, durationMs]);

  const [activeIndex, setActiveIndex] = useState(-1);
  const shown = useRef(-1);
  const clock = useRef(0);
  /** How far the clock still has to move to be right. It gets there without a jump. */
  const pull = useRef(0);
  /** Someone is dragging along the song, so the lyrics wait where they point. */
  const held = useRef(false);
  const latest = useRef({ timeline, breaks, offsetMs, onItem });
  useLayoutEffect(() => {
    latest.current = { timeline, breaks, offsetMs, onItem };
  });

  const showProgress = useCallback(() => {
    const { timeline, offsetMs } = latest.current;
    const active = timeline[shown.current];
    if (active) item.current?.style.setProperty("--line-progress", itemProgress(active, clock.current + offsetMs).toFixed(4));
  }, [item]);

  const paint = useCallback(() => {
    const { timeline, breaks, offsetMs, onItem } = latest.current;
    const at = clock.current + offsetMs;
    setInterlude(latest, breaks.some((b) => b.timeMs <= at && at < b.endMs));
    const index = itemAt(timeline, at);
    if (index !== shown.current) {
      shown.current = index;
      setActiveIndex(index);
      if (timeline.length > 0) {
        const active = timeline[index];
        const next = timeline.slice(index + 1).find((t) => t.kind === "lyric");
        usePlayerStore.getState().setLiveLyrics(!active ? "" : active.kind === "lyric" ? active.text : "•••", next?.text ?? "");
        if (active) onItem?.(active);
      }
    }
    showProgress();
  }, [showProgress]);

  useEffect(() => {
    let pointerDown = false;
    const press = () => (pointerDown = true);
    const release = () => (pointerDown = held.current = false);
    window.addEventListener("pointerdown", press, true);
    window.addEventListener("pointerup", release, true);
    window.addEventListener("pointercancel", release, true);

    const stop = usePlayerStore.subscribe((now, before) => {
      if (now.track?.id !== before.track?.id) {
        // The lines are still the last song's. The new ones are shown once they're here.
        held.current = false;
        clock.current = positionNow();
        shown.current = -1;
        setActiveIndex(-1);
        setInterlude(latest, false);
        now.setLiveLyrics("", "");
        return;
      }
      const synced = now.authoritativeSyncAt !== before.authoritativeSyncAt;
      const moved = synced || now.progressMs !== before.progressMs || now.progressUpdatedAt !== before.progressUpdatedAt;
      if (!moved && now.isPlaying === before.isPlaying) return;
      if (synced) held.current = false;
      else if (pointerDown && moved && isJump(before, now)) held.current = true;

      const exact = held.current ? now.progressMs : positionNow();
      const drift = Math.abs(exact - clock.current);
      // Small differences while playing are only the player rounding its position
      if (!now.isPlaying || held.current || drift > (!synced ? 1200 : now.localActive ? 400 : 250)) {
        clock.current = exact;
        pull.current = 0;
        paint();
      } else if (synced && now.localActive) pull.current = exact - clock.current; // Glint knows its own position exactly
    });
    return () => {
      stop();
      window.removeEventListener("pointerdown", press, true);
      window.removeEventListener("pointerup", release, true);
      window.removeEventListener("pointercancel", release, true);
      setInterlude(latest, false);
    };
  }, [paint]);

  useEffect(() => {
    if (!held.current) clock.current = positionNow();
    paint();
  }, [paint, timeline, breaks, offsetMs, trackId]);

  // A new line starts without its progress, and nothing would add it while paused
  useLayoutEffect(showProgress, [showProgress, activeIndex, timeline]);

  const runs = isPlaying && timeline.length > 0;
  useEffect(() => {
    if (!runs) return;
    if (!held.current) clock.current = positionNow();
    if (!visible) {
      const timer = window.setInterval(() => {
        if (!held.current) clock.current = positionNow();
        paint();
      }, HIDDEN_MS);
      return () => window.clearInterval(timer);
    }
    let last = performance.now();
    let frame = 0;
    const step = (now: number) => {
      if (now - last < MIN_STEP_MS) {
        frame = window.requestAnimationFrame(step);
        return;
      }
      const passed = now - last;
      last = now;
      if (!held.current) {
        const { speed, track } = usePlayerStore.getState();
        // Frames stop while the window is hidden
        const part = pull.current * Math.min(1, Math.max(0, passed) / 600);
        pull.current = passed < 250 ? pull.current - part : 0;
        clock.current = passed < 250 ? Math.min(clock.current + Math.max(0, Math.max(0, passed) * speed + part), track?.durationMs || 600_000) : positionNow();
      }
      paint();
      frame = window.requestAnimationFrame(step);
    };
    frame = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(frame);
  }, [runs, paint, visible]);

  return activeIndex;
}
