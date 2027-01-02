import { type CSSProperties, useEffect, useRef, useState } from "react";
import { InBackdrop } from "@/components/party/InBackdrop";
import { Met } from "@/components/party/Met";
import { useEstimatedBpm } from "@/lib/audio/beatSync";
import { useAudioVisualizerStore } from "@/lib/audio/systemAudioVisualizer";
import { useReducedMotion } from "@/lib/motion";
import { usePartyStore } from "@/lib/party/partyStore";
import { DISCO_MS, NO_DISCO, watchForDisco } from "@/lib/party/surprises";
import { useSummon } from "@/lib/party/summon";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

const LOOK_MS = 2000;
const LEAVE_MS = 2600;
const LOOKS_UP_MS = 7000;

/** What was seen of the current song. Kept while the Ambient player closes, so a song only gets one chance. */
let watch = NO_DISCO;

/** With a steady 120 BPM, a disco ball sometimes comes down into the Ambient player for a while. */
export function DiscoBall({ open }: { open: boolean }) {
  const reduced = useReducedMotion();
  const calm = useAppStore((s) => s.animationPreset === "minimal");
  const listening = useAudioVisualizerStore((s) => s.active);
  const moving = useAppStore((s) => s.ambientMotion);
  const looks = open && listening && moving && !reduced && !calm;
  const [phase, setPhase] = useState<"away" | "here" | "leaving">("away");

  useEffect(() => {
    if (!looks) return setPhase("away");
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      const { track, isPlaying } = usePlayerStore.getState();
      const song = isPlaying && track ? `${track.title}\n${track.artist}` : null;
      const seen = watchForDisco(watch, { song, bpm: useEstimatedBpm.getState().bpm, at: Date.now() }, Math.random);
      // The first song that's looked at isn't a change
      if (song === null || (watch.song !== null && seen.watch.song !== watch.song)) setPhase((p) => (p === "here" ? "leaving" : p));
      watch = seen.watch;
      if (seen.lower) setPhase("here");
    }, LOOK_MS);
    return () => window.clearInterval(timer);
  }, [looks]);

  useSummon("disco", () => setPhase("here"));
  useEffect(() => {
    if (phase === "away") return;
    const timer = window.setTimeout(() => setPhase(phase === "here" ? "leaving" : "away"), phase === "here" ? DISCO_MS : LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  // Luna sleeps on the record below it, and looks up
  useEffect(() => {
    if (!looks || phase !== "here") return;
    usePartyStore.setState({ disco: true });
    const timer = window.setTimeout(() => usePartyStore.setState({ disco: false }), LOOKS_UP_MS);
    return () => {
      window.clearTimeout(timer);
      usePartyStore.setState({ disco: false });
    };
  }, [looks, phase]);

  if (!looks || phase === "away") return null;
  return (
    <InBackdrop>
      <div aria-hidden data-phase={phase} className="party-over party-disco">
        <Met id="disco" />
        {SPOTS.map((style, i) => <span key={i} className="party-spot" style={style} />)}
        <div className="party-ball">
          <Ball />
        </div>
      </div>
    </InBackdrop>
  );
}

/** Soft spots of light that wander slowly over the room, each on its own way. */
const SPOTS: CSSProperties[] = Array.from({ length: 16 }, (_, i) => {
  const part = (i * 0.618) % 1;
  const size = 34 + ((i * 29) % 44);
  return {
    left: `${part * 100}%`,
    top: `${8 + ((i * 37) % 84)}%`,
    width: size,
    height: size * 0.72,
    animationDuration: `${19 + ((i * 7) % 11)}s`,
    animationDelay: `${-((i * 5) % 17)}s`,
    "--spot-x": `${i % 2 ? 26 : -26}vw`,
    "--spot-y": `${((i * 13) % 17) - 8}vh`,
    "--spot-color": `oklch(0.94 0.05 ${Math.round(part * 360)})`,
  } as CSSProperties;
});

const SIZE = 88;
const ROWS = 11;
const FRAME_MS = 70;
const TURN_MS = 26_000;

/** Draws the mirrors of a turning ball. They brighten and dim smoothly, without glints that flash. */
function drawBall(ctx: CanvasRenderingContext2D, turn: number) {
  const r = SIZE / 2 - 1;
  ctx.clearRect(0, 0, SIZE, SIZE);
  ctx.save();
  ctx.translate(SIZE / 2, SIZE / 2);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = "#343846";
  ctx.fill();
  for (let row = 0; row < ROWS; row++) {
    const top = -Math.PI / 2 + (Math.PI * row) / ROWS;
    const bottom = top + Math.PI / ROWS - 0.035;
    const middle = (top + bottom) / 2;
    const count = Math.max(4, Math.round(Math.cos(middle) * ROWS * 2));
    for (let i = 0; i < count; i++) {
      const from = ((i / count + turn) % 1) * Math.PI * 2 - Math.PI;
      const to = from + (Math.PI * 2) / count - 0.05;
      const facing = Math.cos((from + to) / 2);
      if (facing < 0.04) continue;
      const point = (lng: number, lat: number) => [Math.sin(lng) * Math.cos(lat) * r, Math.sin(lat) * r] as const;
      const across = (from + to) / 2;
      // Light from the upper left, and each mirror hangs a little differently
      const light = 0.5 + 0.5 * Math.sin(across * 2.1 + middle * 3 + ((i * 7 + row * 13) % 10) * 0.63);
      const lit = facing * (0.55 + 0.45 * Math.cos(middle + 0.5)) * (0.45 + 0.55 * light);
      ctx.beginPath();
      ctx.moveTo(...point(from, top));
      ctx.lineTo(...point(to, top));
      ctx.lineTo(...point(to, bottom));
      ctx.lineTo(...point(from, bottom));
      ctx.closePath();
      ctx.fillStyle = `hsl(${215 + across * 45} ${22 + light * 26}% ${26 + lit * 66}%)`;
      ctx.fill();
    }
  }
  ctx.restore();
}

/** With `still` it hangs there without turning. */
export function Ball({ still }: { still?: boolean }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    if (still) return drawBall(ctx, 0);
    const start = performance.now();
    const draw = () => {
      if (!document.hidden) drawBall(ctx, (performance.now() - start) / TURN_MS);
    };
    draw();
    const timer = window.setInterval(draw, FRAME_MS);
    return () => window.clearInterval(timer);
  }, [still]);
  return <canvas ref={ref} width={SIZE * 2} height={SIZE * 2} />;
}
