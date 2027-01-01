import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useMusicPulse } from "@/hooks/useMusicPulse";
import { usePartyStore } from "@/lib/party/partyStore";
import { type CatMood, catComesBy, catNext, petCat } from "@/lib/party/surprises";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

/**
 * A cat that sits on the player bar for a while. Typing "cat" calls it, and very rarely it comes by itself.
 * While the music is paused it naps, and while the Ambient player covers the bar, it waits.
 */
export function PlayerCat() {
  const here = usePartyStore((s) => s.cat);
  const callCat = usePartyStore((s) => s.callCat);
  const song = usePlayerStore((s) => s.track?.id);
  useEffect(() => {
    if (song && catComesBy(Math.random())) callCat();
  }, [song, callCat]);

  // Turning the surprises off sends it away for good
  const sendAway = usePartyStore((s) => s.sendCatAway);
  useEffect(() => sendAway, [sendAway]);

  // Inside the bar, so the cat moves along with it in every theme
  const covered = useAppStore((s) => s.ambientOpen);
  const bar = here && !covered ? document.querySelector(".glint-player-bar") : null;
  return bar && createPortal(<Cat />, bar);
}

function Cat() {
  const sendAway = usePartyStore((s) => s.sendCatAway);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const [mood, setMood] = useState<CatMood>("sitting");
  const ref = useRef<HTMLButtonElement | null>(null);
  useMusicPulse(ref, isPlaying && mood === "sitting");

  useEffect(() => {
    const next = catNext(mood, isPlaying);
    if (!next) return;
    const timer = window.setTimeout(() => (next.mood === "gone" ? sendAway() : setMood(next.mood)), next.afterMs);
    return () => window.clearTimeout(timer);
  }, [mood, isPlaying, sendAway]);
  const asleep = mood === "napping" || mood === "dreaming";

  return (
    <button
      ref={ref}
      type="button"
      aria-label="Pet the cat"
      data-mood={mood}
      className="party-cat"
      onClick={() => setMood(petCat)}
    >
      {asleep ? <SleepingCat /> : <CatDrawing />}
      {mood === "napping" && <span aria-hidden className="party-zzz"><i>z</i><i>z</i><i>z</i></span>}
      {(mood === "purring" || mood === "dreaming") && <span role="status" className="party-purr">purrr…</span>}
    </button>
  );
}

function CatDrawing() {
  return (
    <svg viewBox="0 0 84 92" width="66" height="72" aria-hidden>
      {/* The tail hangs down over the edge of the bar */}
      <path className="cat-tail" d="M58 70c10 0 14 4 13 11-1 6-7 7-8 2" />
      <path className="cat-fur" d="M22 74c-2-20 5-34 20-34s22 14 20 34c0 1-1 2-2 2H24c-1 0-2-1-2-2Z" />
      <path className="cat-chest" d="M34 52c2 9 14 9 16 0 3 8 1 15-8 15s-11-7-8-15Z" />
      <ellipse className="cat-paw" cx="35" cy="74" rx="6.5" ry="3.8" />
      <ellipse className="cat-paw" cx="49" cy="74" rx="6.5" ry="3.8" />
      <g className="cat-head">
        <path className="cat-fur" d="M20 30 21 9c0-2 2-3 4-1l9 9c5-1 11-1 16 0l9-9c2-2 4-1 4 1l1 21c0 12-9 19-22 19S20 42 20 30Z" />
        <path className="cat-ear" d="m24.5 13 .3 8 5.2-3.400ZM59.5 13l-.3 8-5.2-3.400Z" />
        <g className="cat-eyes">
          <ellipse className="cat-eye" cx="33" cy="30" rx="4.6" ry="5" />
          <ellipse className="cat-eye" cx="51" cy="30" rx="4.6" ry="5" />
          <g className="cat-pupils">
            <ellipse cx="33" cy="30" rx="1.7" ry="4" />
            <ellipse cx="51" cy="30" rx="1.7" ry="4" />
          </g>
        </g>
        <path className="cat-line cat-happy" d="M28.5 31.500q4.5-5 9 0M46.5 31.500q4.5-5 9 0" />
        <path className="cat-nose" d="M40 36.500h4L42 39Z" />
        <path className="cat-line" d="M42 39v1.500m0 0q-2.5 2.8-5 .8m5-.8q2.5 2.8 5 .8" />
        <path className="cat-line cat-whiskers" d="M27 37.5 16 36m11 4.500L17 43m40-5.500L68 36m-11 4.500L67 43" />
      </g>
      <path className="cat-collar" d="M31 47.500q11 6 22 0" />
      <circle className="cat-bell" cx="42" cy="52.5" r="2.6" />
    </svg>
  );
}

/** Curled up, with the tail around it. */
function SleepingCat() {
  return (
    <svg viewBox="0 0 84 92" width="66" height="72" aria-hidden>
      <path className="cat-fur cat-breath" d="M8 63c0-15 14-24 33-24s35 9 35 23c0 11-10 15-34 15S8 74 8 63Z" />
      <g className="cat-sleepy-head">
        <path className="cat-fur" d="M9 58 8 43c0-2 2-3 3-1l7 6c4-1 9-1 13 0l7-6c2-2 4-1 4 1l-1 15c0 10-7 16-16 16S9 68 9 58Z" />
        <path className="cat-ear" d="m11 46 .4 6 3.800-2.600ZM39 46l-.4 6-3.800-2.600Z" />
        <path className="cat-line cat-asleep" d="M14.500 59q3.500 3.200 7 0M28.500 59q3.500 3.200 7 0" />
        <path className="cat-nose" d="M23.200 63.500h3.600L25 65.700Z" />
        <path className="cat-line" d="M25 65.700q-2 2.400-4 .7m4-.7q2 2.400 4 .7" />
      </g>
      <path className="cat-tail cat-tail-around" d="M73 66c1 9-9 12-22 11-7 0-13-1-18-3" />
    </svg>
  );
}
