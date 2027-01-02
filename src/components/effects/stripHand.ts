import { useEffect, useRef, type PointerEvent, type RefObject } from "react";
import { isAndroidRuntime } from "@/lib/runtime";
import { aheadIn, useEffectPrefs } from "@/lib/effects/prefs";
import type { BuildHand } from "@/lib/local/buildHand";
import { type Road, type Snap, snapTo } from "@/lib/local/road";
import { scratch } from "@/lib/local/scratch";
import { usePlayerStore } from "@/store/playerStore";

/** A finger that moves less than this meant to tap. */
const DRAG_PX = 5;
/** How far beside a line a mouse and a finger still get it. */
const MOUSE_PX = 9;
const FINGER_PX = 18;
/** The sound under the hand catches up with it this quickly, in seconds, and never runs faster than this. */
const CATCH_UP = 0.06;
const FASTEST = 8;
/** Letting go at the very end would start the next song by accident. */
const KEEP_FROM_END = 0.5;

/** What's shown of the song, in seconds of it. */
export interface Window {
  from: number;
  span: number;
}

type Grip = { on: "song" } | { on: "landing" } | { on: "start" } | { on: "drop"; beat: number; others: number[] };
type Gesture = Grip & { pointer: number; x: number; place: number; song: string | undefined; moved: boolean };

/** What's under a pointer: the landing first, then the start of the build-up, then a drop. */
export function gripAt(builds: Pick<BuildHand, "landing" | "aimed" | "place">, road: Pick<Road, "beats" | "drops">, x: number, toX: (at: number) => number, reach: number): Grip {
  const near = (at: number) => Math.abs(toX(at) - x) <= reach;
  const { landing } = builds;
  if (builds.aimed && landing) {
    if (near(landing.at)) return { on: "landing" };
    if (landing.from > builds.place && near(landing.from)) return { on: "start" };
  }
  const beat = road.drops.filter((drop) => near(road.beats[drop])).sort((a, b) => Math.abs(toX(road.beats[a]) - x) - Math.abs(toX(road.beats[b]) - x))[0];
  return beat === undefined ? { on: "song" } : { on: "drop", beat, others: road.drops.filter((drop) => drop !== beat) };
}

/** With Alt, a hand moves by single beats for a moment. */
const snapNow = (e: { altKey: boolean }): Snap => (e.altKey ? "beat" : useEffectPrefs.getState().snap);

/** More than 1 shows more of the song. Where the song is stays where it is. */
export const zoomBy = (times: number, from = useEffectPrefs.getState().ahead) => useEffectPrefs.getState().set({ ahead: aheadIn(from * times) });
/** How far the wheel turns for twice as much. */
const WHEEL_DOUBLE = 400;

const songNow = () => usePlayerStore.getState().track;

/** The song is heard under the finger, as on a record. */
class Follower {
  target: number;
  private heard: number;
  private last = performance.now();
  private request = 0;
  private song = songNow()?.id;
  private onOtherSong: () => void;

  constructor(at: number, onOtherSong: () => void) {
    this.onOtherSong = onOtherSong;
    this.target = this.heard = at;
    if (usePlayerStore.getState().isPlaying && !isAndroidRuntime()) this.follow();
  }

  private follow = () => {
    if (songNow()?.id !== this.song) return this.onOtherSong();
    const now = performance.now();
    const passed = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const away = this.target - this.heard;
    const speed = Math.abs(away) < 0.004 ? 0 : Math.max(-FASTEST, Math.min(FASTEST, away / CATCH_UP));
    this.heard += speed * Math.min(passed, CATCH_UP);
    scratch(speed / (usePlayerStore.getState().speed || 1), 0);
    this.request = requestAnimationFrame(this.follow);
  };

  end() {
    if (!this.request) return;
    cancelAnimationFrame(this.request);
    scratch(null, 0);
  }
}

/** A tap points at a beat. Dragging moves the song, or what's under the finger: the landing, the start of the build-up or a drop. */
export function useStripHand(el: RefObject<HTMLElement | null>, buildsNow: () => BuildHand | null, windowOf: (road: Road, place: number) => Window) {
  const gesture = useRef<Gesture | null>(null);
  const follower = useRef<Follower | null>(null);
  /** Every finger on the strip, and how far two of them were apart when they started to zoom. */
  const fingers = useRef(new Map<number, number>());
  const pinch = useRef<{ apart: number; ahead: number } | null>(null);

  const scaleOf = (road: Road, place: number) => {
    const box = el.current!.getBoundingClientRect();
    const { from, span } = windowOf(road, place);
    return { box, perPixel: span / box.width, toTime: (x: number) => from + ((x - box.left) / box.width) * span, toX: (at: number) => box.left + ((at - from) / span) * box.width };
  };
  const show = (grip: Grip["on"], holding: boolean) => {
    if (el.current) el.current.dataset.grip = grip === "song" ? (holding ? "held" : "song") : "line";
  };
  const look = (e: PointerEvent, builds: BuildHand, road: Road) => gripAt(builds, road, e.clientX, scaleOf(road, builds.place).toX, e.pointerType === "mouse" ? MOUSE_PX : FINGER_PX);

  /** Everything it holds is let go. */
  const end = (commit: boolean) => {
    const held = gesture.current;
    const builds = buildsNow();
    gesture.current = null;
    if (!held) return;
    show(held.on, false);
    follower.current?.end();
    const at = follower.current?.target;
    follower.current = null;
    if (!builds || !held.moved) return;
    if (at !== undefined) {
      const same = songNow()?.id === held.song;
      if (same) void usePlayerStore.getState().seek(Math.round(at * 1000));
      builds.endScrub(same ? at : null);
    } else if (held.on === "drop") {
      const road = builds.road;
      if (road && songNow()?.id === held.song) builds.setDrops(commit ? road.drops : [...held.others, held.beat]);
    } else builds.letGo();
  };
  const leave = useRef(end);
  leave.current = end;
  useEffect(() => () => leave.current(false), []);

  useEffect(() => {
    const strip = el.current;
    if (!strip) return;
    // The panel scrolls with the wheel too, so it only zooms with Ctrl or after a click on the strip
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && document.activeElement !== strip) return;
      e.preventDefault();
      const pixels = e.deltaY * (e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 33 : 1);
      zoomBy(2 ** (pixels / WHEEL_DOUBLE));
    };
    strip.addEventListener("wheel", onWheel, { passive: false });
    return () => strip.removeEventListener("wheel", onWheel);
  }, [el]);

  const apart = () => {
    const [a, b] = [...fingers.current.values()];
    return Math.max(20, Math.abs(a - b));
  };
  const lift = (e: PointerEvent) => {
    fingers.current.delete(e.pointerId);
    if (fingers.current.size === 0) pinch.current = null;
  };

  return {
    onPointerDown(e: PointerEvent) {
      const builds = buildsNow();
      const road = builds?.road;
      if (e.button !== 0) return;
      fingers.current.set(e.pointerId, e.clientX);
      if (fingers.current.size === 2) {
        end(false);
        e.currentTarget.setPointerCapture(e.pointerId);
        pinch.current = { apart: apart(), ahead: useEffectPrefs.getState().ahead };
      }
      if (pinch.current || gesture.current || !builds || !road) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      gesture.current = { ...look(e, builds, road), pointer: e.pointerId, x: e.clientX, place: builds.place, song: songNow()?.id, moved: false };
    },
    onPointerMove(e: PointerEvent) {
      if (fingers.current.has(e.pointerId)) fingers.current.set(e.pointerId, e.clientX);
      // The finger that stays longer does nothing more
      if (pinch.current) {
        if (fingers.current.size === 2) zoomBy(pinch.current.apart / apart(), pinch.current.ahead);
        return;
      }
      const builds = buildsNow();
      const road = builds?.road;
      if (!builds || !road) return;
      const held = gesture.current;
      if (!held) return show(look(e, builds, road).on, false);
      if (held.pointer !== e.pointerId) return;
      if (songNow()?.id !== held.song) return end(false);
      if (!held.moved) {
        if (Math.abs(e.clientX - held.x) < DRAG_PX) return;
        held.moved = true;
        show(held.on, true);
        // From here on, so it doesn't jump
        if (held.on === "song") [held.x, held.place] = [e.clientX, builds.place];
      }
      const { toTime, perPixel } = scaleOf(road, builds.place);
      if (held.on === "landing") return builds.dragLanding(toTime(e.clientX), snapNow(e));
      if (held.on === "start") return builds.dragStart(toTime(e.clientX));
      if (held.on === "drop") return builds.setDrops([...held.others, snapTo(road, toTime(e.clientX), snapNow(e))], false);
      const last = Math.max(0, (songNow()?.durationMs ?? 0) / 1000 - KEEP_FROM_END);
      const at = Math.max(0, Math.min(last, held.place - (e.clientX - held.x) * perPixel));
      builds.scrub(at);
      (follower.current ??= new Follower(held.place, () => end(false))).target = at;
      usePlayerStore.getState().setProgressPreview(Math.round(at * 1000));
    },
    onPointerUp(e: PointerEvent) {
      lift(e);
      const held = gesture.current;
      if (held?.pointer !== e.pointerId) return;
      const builds = buildsNow();
      const tapped = !held.moved && held.on !== "landing" && held.on !== "start";
      end(true);
      if (tapped && builds?.road) builds.aimAt(held.on === "drop" ? builds.road.beats[held.beat] : scaleOf(builds.road, builds.place).toTime(e.clientX), held.on === "drop" ? "beat" : snapNow(e));
    },
    onPointerCancel(e: PointerEvent) {
      lift(e);
      end(false);
    },
    onLostPointerCapture(e: PointerEvent) {
      lift(e);
      if (gesture.current?.pointer === e.pointerId) end(false);
    },
  };
}
