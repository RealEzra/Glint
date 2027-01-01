import { useRef } from "react";
import { Screen } from "@/components/studio/Screen";
import { clamp, hertzToPart, partToHertz, readSpectrum } from "@/lib/studio/dsp";
import { ink, type Rgb } from "@/lib/studio/ink";
import { currentSampleRate, currentSpectrum, soundRests } from "@/lib/studio/sound";

const ROWS = 200;
const PIXELS_PER_SECOND = 45;
const QUIET_DB = -84;
const LOUD_DB = -22;
const tilts = Float32Array.from({ length: ROWS }, (_, i) => Math.log2(partToHertz((i + 0.5) / ROWS) / 1000) * 3);

/** From dark over the app's color to almost white, in 64 steps. */
function heat(glow: Rgb, bright: Rgb, hot: Rgb): Uint8ClampedArray {
  const stops: [number, Rgb, number][] = [[0, glow, 0], [0.45, glow, 0.5], [0.75, glow, 1], [0.92, hot, 1], [1, bright, 1]];
  const out = new Uint8ClampedArray(64 * 4);
  for (let i = 0; i < 64; i++) {
    const at = i / 63;
    const next = Math.max(1, stops.findIndex(([part]) => part >= at));
    const [from, a, alphaA] = stops[next - 1], [to, b, alphaB] = stops[next];
    const part = (at - from) / (to - from);
    for (let c = 0; c < 3; c++) out[i * 4 + c] = a[c] + (b[c] - a[c]) * part;
    out[i * 4 + 3] = (alphaA + (alphaB - alphaA) * part) * 255;
  }
  return out;
}

export function SpectrogramTool() {
  const painting = useRef<{ canvas: HTMLCanvasElement; at: number; owed: number } | null>(null);
  const colors = useRef<{ key: Rgb | null; map: Uint8ClampedArray }>({ key: null, map: new Uint8ClampedArray(256) });
  const levels = useRef(new Float32Array(ROWS));

  return (
    <Screen
      label="Spectrogram, the last seconds of sound with low tones at the bottom"
      className="h-full min-h-56"
      paint={(ctx, width, height, seconds) => {
        // The picture goes around in circles on a canvas of its own, so nothing has to be copied
        const wide = Math.round(width);
        let picture = painting.current;
        if (picture?.canvas.width !== wide) {
          const canvas = Object.assign(document.createElement("canvas"), { width: wide, height: ROWS });
          picture = painting.current = { canvas, at: 0, owed: 0 };
        }
        const paint = picture.canvas.getContext("2d")!;
        // It stands still while the music is paused, instead of scrolling away
        if (!soundRests()) picture.owed += seconds * PIXELS_PER_SECOND;
        const columns = Math.min(wide, Math.floor(picture.owed));
        picture.owed -= columns;
        if (columns > 0) {
          if (colors.current.key !== ink.glow) colors.current = { key: ink.glow, map: heat(ink.glow, ink.bright, ink.hot) };
          readSpectrum(currentSpectrum(), currentSampleRate(), levels.current);
          const column = paint.createImageData(1, ROWS);
          for (let row = 0; row < ROWS; row++) {
            const step = ROWS - 1 - row;
            const color = Math.round(clamp((levels.current[step] + tilts[step] - QUIET_DB) / (LOUD_DB - QUIET_DB), 0, 1) * 63) * 4;
            column.data.set(colors.current.map.subarray(color, color + 4), row * 4);
          }
          for (let i = 0; i < columns; i++) {
            paint.putImageData(column, picture.at, 0);
            picture.at = (picture.at + 1) % wide;
          }
        }
        ctx.clearRect(0, 0, width, height);
        const older = wide - picture.at;
        if (older > 0) ctx.drawImage(picture.canvas, picture.at, 0, older, ROWS, 0, 0, older, height);
        if (picture.at > 0) ctx.drawImage(picture.canvas, 0, 0, picture.at, ROWS, older, 0, picture.at, height);
      }}
    >
      {[[100, "100"], [1000, "1k"], [10_000, "10k"]].map(([hertz, name]) => (
        <span key={name} aria-hidden className="studio-screen-note studio-row-mark" style={{ bottom: `${hertzToPart(hertz as number) * 100}%` }}>{name}</span>
      ))}
    </Screen>
  );
}
