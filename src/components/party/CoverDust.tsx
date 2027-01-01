import { useEffect, useRef, useState } from "react";
import { useMet } from "@/components/party/Met";
import { calendarNow } from "@/lib/clock";
import { usePartyStore } from "@/lib/party/partyStore";
import { rowNote, songNote } from "@/lib/party/songNote";
import { awardFor, DustCloth, gathersDust } from "@/lib/party/surprises";
import { isAndroidRuntime, isDemoMode, isMainWindow } from "@/lib/runtime";
import { useExtrasStore } from "@/store/extrasStore";
import { usePlayerStore } from "@/store/playerStore";

const SIZE = 400;
/** How wide a wipe is, as a part of the cover. */
const WIPE = 0.17;
/** After this much music, the rest blows away by itself. */
const STAYS_S = 21;
const BLOW_MS = 2400;

/** Notes tell what someone listened to, so they stay in Glint's own window. */
const tellsNotes = () => isMainWindow() || isAndroidRuntime() || isDemoMode();

/** Looks up each song once when it starts. A moment later its new play is in the history too. */
export function SongWatch() {
  const song = usePlayerStore((s) => s.track?.id);
  const loaded = useExtrasStore((s) => s.historyLoaded);
  const plays = useExtrasStore((s) => s.listeningHistory.length);
  const { setDusty, setAward, setNote } = usePartyStore.getState();
  useEffect(() => {
    const { track } = usePlayerStore.getState();
    const history = useExtrasStore.getState().listeningHistory;
    setDusty(track && gathersDust(history, track, calendarNow().getTime()) ? track.id : null);
    const award = track && awardFor(history, track);
    setAward(award && { ...award, song: track.id });
    const note = track && tellsNotes() ? songNote(history, track, calendarNow()) : null;
    setNote(note ? { song: track!.id, text: note } : null);
  }, [song, loaded, setDusty, setAward, setNote]);
  useEffect(() => {
    const { track } = usePlayerStore.getState();
    // One line for each song is enough
    if (!track || !tellsNotes() || usePartyStore.getState().note) return;
    const text = rowNote(useExtrasStore.getState().listeningHistory, track);
    if (text) setNote({ song: track.id, text });
  }, [plays, setNote]);
  // Turning the surprises off cleans everything
  useEffect(() => () => {
    setDusty(null);
    setAward(null);
    setNote(null);
  }, [setDusty, setAward, setNote]);
  return null;
}

/** Dust on the cover of a song that wasn't played for a year. Wipe it off, or let the music do it. */
export function CoverDust() {
  const song = usePlayerStore((s) => s.track?.id);
  const dusty = usePartyStore((s) => s.dusty);
  return song && dusty === song ? <Dust key={song} /> : null;
}

function Dust() {
  useMet("dust");
  const ref = useRef<HTMLCanvasElement | null>(null);
  const cleanDust = usePartyStore((s) => s.cleanDust);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const [blowing, setBlowing] = useState(false);
  const seen = useRef(0);

  useEffect(() => {
    if (!blowing) return;
    const timer = window.setTimeout(cleanDust, BLOW_MS);
    return () => window.clearTimeout(timer);
  }, [blowing, cleanDust]);

  useEffect(() => {
    if (blowing || !isPlaying) return;
    // Only while someone could see it
    const timer = window.setInterval(() => {
      if (!document.hidden && ++seen.current >= STAYS_S) setBlowing(true);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [blowing, isPlaying]);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (canvas && ctx) return wipeWithPointer(canvas, ctx, () => setBlowing(true));
  }, []);

  return <canvas ref={ref} width={SIZE} height={SIZE} aria-hidden data-blowing={blowing} className="party-dust" />;
}

function drawDust(ctx: CanvasRenderingContext2D) {
  ctx.globalCompositeOperation = "source-over";
  ctx.shadowBlur = 0;
  ctx.clearRect(0, 0, SIZE, SIZE);
  const anywhere = () => Math.random() * SIZE;
  ctx.fillStyle = "rgb(200 192 178 / 0.13)";
  ctx.fillRect(0, 0, SIZE, SIZE);
  // Thicker in some places than in others
  for (let i = 0; i < 9; i++) {
    const [x, y, r] = [anywhere(), anywhere(), SIZE * (0.15 + Math.random() * 0.2)];
    const cloud = ctx.createRadialGradient(x, y, 0, x, y, r);
    cloud.addColorStop(0, "rgb(214 206 192 / 0.1)");
    cloud.addColorStop(1, "rgb(214 206 192 / 0)");
    ctx.fillStyle = cloud;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 1300; i++) {
    ctx.fillStyle = `rgb(238 231 216 / ${(0.12 + Math.random() * 0.4).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(anywhere(), anywhere(), 0.4 + Math.random() ** 3 * 1.7, 0, Math.PI * 2);
    ctx.fill();
  }
  // A few hairs
  ctx.strokeStyle = "rgb(242 237 224 / 0.45)";
  ctx.lineWidth = 0.8;
  for (let i = 0; i < 12; i++) {
    const [x, y] = [anywhere(), anywhere()];
    const near = () => (Math.random() - 0.5) * 44;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + near(), y + near(), x + near(), y + near());
    ctx.stroke();
  }
}

/** How far the record under the dust is turned. Covers aren't. */
function discAngle(canvas: HTMLCanvasElement): number {
  const { transform } = getComputedStyle(canvas.parentElement!);
  if (transform === "none") return 0;
  const { a, b } = new DOMMatrixReadOnly(transform);
  return Math.atan2(b, a);
}

/**
 * Draws the dust and takes it off where the mouse or a finger goes. `onClean` is called when little is left.
 * On a record it turns with the disc, so holding still over it wipes a ring.
 */
function wipeWithPointer(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, onClean: () => void) {
  drawDust(ctx);
  ctx.globalCompositeOperation = "destination-out";
  ctx.lineCap = "round";
  ctx.strokeStyle = "rgb(0 0 0 / 0.8)";
  ctx.shadowColor = "#000";
  ctx.shadowBlur = 10;
  ctx.lineWidth = WIPE * SIZE;

  const cloth = new DustCloth();
  let pointer: { x: number; y: number } | null = null;
  let from: { x: number; y: number } | null = null;
  let frame = 0;
  let turnedTo = 0;

  /** Where the pointer is on the dust, from 0 to 1, also when the disc under it is turned. */
  const onDust = (at: { x: number; y: number }) => {
    const box = canvas.getBoundingClientRect();
    const angle = -discAngle(canvas);
    // The box around something turned is larger, but has the same middle
    const size = box.width / (Math.abs(Math.cos(angle)) + Math.abs(Math.sin(angle)));
    const x = (at.x - box.left - box.width / 2) / size;
    const y = (at.y - box.top - box.height / 2) / size;
    return { x: 0.5 + x * Math.cos(angle) - y * Math.sin(angle), y: 0.5 + x * Math.sin(angle) + y * Math.cos(angle) };
  };

  const wipe = () => {
    frame = 0;
    if (!pointer) return;
    const to = onDust(pointer);
    const start = from ?? to;
    const length = Math.hypot(to.x - start.x, to.y - start.y);
    if (!from || length > 0.004) {
      ctx.beginPath();
      ctx.moveTo(start.x * SIZE, start.y * SIZE);
      ctx.lineTo(to.x * SIZE, to.y * SIZE);
      ctx.stroke();
      from = to;
      const steps = Math.ceil(length / (WIPE / 2)) || 1;
      let clean = false;
      for (let i = 1; i <= steps; i++) clean = cloth.wipe(start.x + ((to.x - start.x) * i) / steps, start.y + ((to.y - start.y) * i) / steps, WIPE / 2);
      if (clean) {
        stop();
        return onClean();
      }
    }
    // Under a pointer that rests, only a turning disc still moves
    const angle = discAngle(canvas);
    if (angle !== turnedTo) frame = requestAnimationFrame(wipe);
    turnedTo = angle;
  };

  const onMove = (e: PointerEvent) => {
    const box = canvas.getBoundingClientRect();
    // A hand on the record keeps the pointer for the whole disc
    const over = e.target === canvas || (e.target instanceof Element && e.target.contains(canvas) && e.target.hasPointerCapture(e.pointerId));
    if (!over || e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) return onLeave();
    pointer = { x: e.clientX, y: e.clientY };
    if (!frame) frame = requestAnimationFrame(wipe);
  };
  const onLeave = () => {
    pointer = from = null;
    cancelAnimationFrame(frame);
    frame = 0;
  };
  const onUp = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") onLeave();
  };
  const stop = () => {
    onLeave();
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onLeave);
    document.documentElement.removeEventListener("pointerleave", onLeave);
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onLeave);
  document.documentElement.addEventListener("pointerleave", onLeave);
  return stop;
}
