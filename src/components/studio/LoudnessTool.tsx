import { useEffect, useRef } from "react";
import { RotateCcw } from "lucide-react";
import { Screen } from "@/components/studio/Screen";
import { clamp, LoudnessMeter, SILENCE_DB } from "@/lib/studio/dsp";
import { ink, tint } from "@/lib/studio/ink";
import { soundRests, subscribeSamples } from "@/lib/studio/sound";
import { formatDuration } from "@/lib/utils";
import { usePlayerStore } from "@/store/playerStore";

const LOWEST = -45;
/** What most streaming services turn songs to. */
const STREAMING = -14;
/** Ten values a second for a minute. */
const HISTORY = 600;

const part = (lufs: number) => clamp((lufs - LOWEST) / -LOWEST, 0, 1);
const shown = (value: number) => (value > SILENCE_DB && Number.isFinite(value) ? value.toFixed(1).replace("-", "−") : "–");

export function LoudnessTool() {
  const meter = useRef(new LoudnessMeter());
  const history = useRef<number[]>([]);
  const texts = useRef<Record<string, HTMLElement | null>>({});
  const writtenAt = useRef(0);

  const reset = () => {
    meter.current.reset();
    history.current = [];
    writtenAt.current = 0;
  };

  useEffect(() => {
    const off = subscribeSamples((left, right, rate) => {
      // A pause isn't part of the song
      if (soundRests()) return;
      meter.current.add(left, right, rate, () => {
        history.current.push(meter.current.shortTerm);
        if (history.current.length > HISTORY) history.current.shift();
      });
    });
    // Each song gets its own measurement
    const offSong = usePlayerStore.subscribe(({ track }, { track: before }) => {
      if (track?.title !== before?.title || track?.artist !== before?.artist) reset();
    });
    return () => {
      off();
      offSong();
    };
  }, []);

  const text = (name: string) => (el: HTMLElement | null) => void (texts.current[name] = el);

  return (
    <div className="flex h-full flex-col gap-3">
      <Screen
        label="Loudness now and over the last minute"
        className="min-h-44 flex-1"
        paint={(ctx, width, height, _seconds, now) => {
          const m = meter.current;
          ctx.clearRect(0, 0, width, height);
          const top = 78, bottom = height - 10, right = width - 74;
          const y = (lufs: number) => bottom - part(lufs) * (bottom - top);

          ctx.font = "500 9px ui-monospace, monospace";
          ctx.textAlign = "left";
          for (const lufs of [STREAMING, -30]) {
            ctx.fillStyle = tint(ink.bright, lufs === STREAMING ? 0.5 : 0.22);
            ctx.fillRect(12, y(lufs), right - 12, 0.75);
            ctx.fillText(String(lufs).replace("-", "−"), 12, y(lufs) - 3);
          }

          // The last minute, newest on the right
          const values = history.current;
          if (values.length > 1) {
            const x = (i: number) => right - ((values.length - 1 - i) / HISTORY) * (right - 12);
            ctx.beginPath();
            // The first 3 seconds have no value yet
            const first = values.findIndex(Number.isFinite);
            values.forEach((v, i) => i >= first && first >= 0 && ctx.lineTo(x(i), y(v)));
            ctx.strokeStyle = tint(ink.glow, 0.95);
            ctx.lineWidth = 1.75;
            ctx.lineJoin = "round";
            ctx.stroke();
            ctx.lineTo(right, bottom);
            ctx.lineTo(x(Math.max(0, first)), bottom);
            const fill = ctx.createLinearGradient(0, top, 0, bottom);
            fill.addColorStop(0, tint(ink.glow, 0.32));
            fill.addColorStop(1, tint(ink.glow, 0));
            ctx.fillStyle = fill;
            ctx.fill();
          }

          // Now
          const resting = soundRests();
          for (const [i, [name, measured]] of ([["M", m.momentary], ["S", m.shortTerm]] as const).entries()) {
            const value = resting ? -Infinity : measured;
            const x = right + 18 + i * 24;
            for (let lufs = LOWEST; lufs < 0; lufs += 1.5) {
              ctx.fillStyle = tint(lufs >= STREAMING + 5 ? ink.hot : ink.glow, lufs < value ? 0.95 : 0.1);
              ctx.fillRect(x, y(lufs + 1.5) + 1, 16, Math.max(1, y(lufs) - y(lufs + 1.5) - 1.25));
            }
            ctx.fillStyle = tint(ink.bright, 0.6);
            ctx.textAlign = "center";
            ctx.fillText(name, x + 8, top - 7);
          }

          if (now - writtenAt.current < 120) return;
          writtenAt.current = now;
          const write = (name: string, value: string) => {
            const el = texts.current[name];
            if (el && el.textContent !== value) el.textContent = value;
          };
          write("integrated", shown(m.integrated));
          write("loudest", shown(m.loudest));
          write("peak", shown(m.peakDb));
          write("time", formatDuration(m.seconds * 1000));
        }}
      >
        <div className="pointer-events-none absolute inset-x-3 top-2 flex items-start justify-between gap-2">
          <p className="studio-readout"><b ref={text("integrated")}>–</b> LUFS</p>
          <p className="studio-screen-note text-right">this song<br /><span ref={text("time")}>0:00</span> measured</p>
        </div>
      </Screen>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <dl className="studio-values">
          <div title="The highest level the speakers reach, also between two samples"><dt>True peak</dt><dd><span ref={text("peak")}>–</span> dBTP</dd></div>
          <div title="The loudest 3 seconds"><dt>Loudest part</dt><dd><span ref={text("loudest")}>–</span> LUFS</dd></div>
        </dl>
        <button type="button" className="studio-key" onClick={reset}><RotateCcw aria-hidden /> Start over</button>
      </div>
    </div>
  );
}
