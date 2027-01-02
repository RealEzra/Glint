import { type CSSProperties, useEffect, useState } from "react";
import { InBackdrop } from "@/components/party/InBackdrop";
import { LunaSitting } from "@/components/party/Luna";
import { Met } from "@/components/party/Met";
import { calendarNow, useCalendarMoves } from "@/lib/clock";
import { isFullMoonNight, type MoonPlace, placeMoon } from "@/lib/party/moon";
import { usePartyStore } from "@/lib/party/partyStore";
import { useSummon } from "@/lib/party/summon";
import { useAppStore } from "@/store/appStore";

const LOOK_MS = 60_000;
/** The cards slide into place first. */
const SETTLE_MS = 900;

/** On the nights of a full moon, one crosses the Ambient player in about the length of an album. */
export function FullMoon({ open }: { open: boolean }) {
  const moved = useCalendarMoves();
  const [full, setFull] = useState(false);
  const [asked, setAsked] = useState(false);
  useSummon("moon", () => setAsked(true));
  useEffect(() => {
    if (!open) return setAsked(false);
    const look = () => setFull(isFullMoonNight(calendarNow()));
    look();
    const timer = window.setInterval(look, LOOK_MS);
    return () => window.clearInterval(timer);
  }, [open, moved]);
  return open && (full || asked) ? <Moon /> : null;
}

function Moon() {
  const [place, setPlace] = useState<MoonPlace | null>(null);
  const layout = useAppStore((s) => s.widgetLayout);
  const words = useAppStore((s) => s.ambientLyrics);
  const luna = usePartyStore((s) => s.pets.includes("luna"));
  useEffect(() => {
    let timer = 0;
    const look = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const player = document.querySelector(".ambient-shell");
        if (!player) return;
        const [width, height] = [window.innerWidth, window.innerHeight];
        const boxes = (of: string) => [...player.querySelectorAll(of)].map((el) => el.getBoundingClientRect()).filter((box) => box.width > 0);
        // Words that stand right on the background. Lyrics scroll, so the moon stays away from everything they scroll in.
        let lyrics: Element | null = player.querySelector(".lyric-line:not(.glass-panel *)");
        while (lyrics && lyrics !== player && !/auto|scroll/.test(getComputedStyle(lyrics).overflowY)) lyrics = lyrics.parentElement;
        setPlace(placeMoon(boxes(".glass-panel"), [...(lyrics ? [lyrics.getBoundingClientRect()] : []), ...boxes(":has(> h2):not(.glass-panel *)")], width, height));
      }, SETTLE_MS);
    };
    look();
    window.addEventListener("resize", look);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("resize", look);
    };
  }, [layout, words]);
  if (!place) return null;
  return (
    <InBackdrop>
      <div aria-hidden className="party-over">
        <Met id="moon" />
        <div key={`${place.from} ${place.y}`} className="party-moon" style={{ width: place.size, top: place.y, "--moon-from": `${place.from}px`, "--moon-to": `${place.to}px` } as CSSProperties}>
          <MoonFace />
          {/* On the record she is somewhere else */}
          {luna && layout !== "vinyl-card" && <div className="party-moon-cat"><i /><LunaSitting /></div>}
        </div>
      </div>
    </InBackdrop>
  );
}

/** With its seas, roughly where they are. */
export function MoonFace() {
  return (
    <svg viewBox="0 0 100 100" className="moon-face">
      <radialGradient id="moon-light" cx="0.42" cy="0.38" r="0.66">
        <stop stopColor="var(--moon-1)" />
        <stop offset="0.72" stopColor="var(--moon-2)" />
        <stop offset="1" stopColor="var(--moon-3)" />
      </radialGradient>
      <filter id="moon-soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="1.7" /></filter>
      <clipPath id="moon-edge"><circle cx="50" cy="50" r="50" /></clipPath>
      <circle cx="50" cy="50" r="50" fill="url(#moon-light)" />
      <g clipPath="url(#moon-edge)" filter="url(#moon-soft)" fill="var(--moon-sea)">
        <path d="M22 26C28 16 42 15 47 22C52 30 45 41 35 42C25 43 17 36 22 26Z" />
        <path d="M10 45C14 38 24 41 28 47C34 55 32 68 24 70C14 72 6 56 10 45Z" opacity="0.8" />
        <path d="M54 27C59 23 67 26 67 32C67 38 59 41 54 37C51 34 51 30 54 27Z" />
        <path d="M63 41C70 36 80 40 79 48C78 54 68 56 63 52C59 49 59 44 63 41Z" />
        <ellipse cx="85" cy="34" rx="4.5" ry="6" />
        <path d="M76 55C81 54 84 59 82 64C79 69 73 66 73 61C73 58 74 56 76 55Z" opacity="0.8" />
        <path d="M36 62C42 58 49 63 47 69C45 74 36 74 34 69C33 66 34 63 36 62Z" opacity="0.7" />
      </g>
      <g fill="var(--moon-1)">
        <circle cx="45" cy="86" r="2.4" opacity="0.8" />
        <circle cx="27" cy="52" r="1.5" opacity="0.7" />
        <path d="M45 86L30 97M45 86L52 62M45 86L66 92M45 86L24 76" stroke="var(--moon-1)" strokeWidth="0.7" opacity="0.28" />
      </g>
    </svg>
  );
}
