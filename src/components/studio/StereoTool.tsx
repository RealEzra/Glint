import { useRef } from "react";
import { Screen, useFrames } from "@/components/studio/Screen";
import { correlation } from "@/lib/studio/dsp";
import { ink, tint } from "@/lib/studio/ink";
import { currentSampleRate, latestSamples } from "@/lib/studio/sound";

/** How long dots glow on the screen. */
const GLOW_SECONDS = 0.16;

export function StereoTool() {
  const buffers = useRef({ left: new Float32Array(4096), right: new Float32Array(4096) });
  const zoom = useRef(1);
  const alike = useRef(1);
  const pointer = useRef<HTMLElement>(null);
  const bar = useRef<HTMLDivElement>(null);

  useFrames(bar, (_now, seconds) => {
    // Also while the picture above it is scrolled away
    const { left, right } = buffers.current;
    latestSamples(left, right);
    const value = correlation(left, right);
    alike.current += ((value ?? 1) - alike.current) * Math.min(1, seconds * 6);
    if (pointer.current) pointer.current.style.transform = `translateX(${((alike.current + 1) * 50).toFixed(1)}%)`;
  });

  return (
    <div className="flex h-full flex-col gap-3">
      <Screen
        label="Stereo picture. A tall shape is narrow sound, a wide one is wide."
        className="min-h-44 flex-1"
        paint={(ctx, width, height, seconds) => {
          const { left, right } = buffers.current;
          latestSamples(left, right);
          // Old dots fade away
          ctx.globalCompositeOperation = "destination-out";
          ctx.fillStyle = `rgba(0, 0, 0, ${1 - Math.exp(-seconds / GLOW_SECONDS)})`;
          ctx.fillRect(0, 0, width, height);
          ctx.globalCompositeOperation = "source-over";

          const size = Math.min(width, height) / 2 - 12;
          const [x, y] = [width / 2, height / 2];
          ctx.strokeStyle = tint(ink.bright, 0.035);
          ctx.lineWidth = 1;
          ctx.beginPath();
          for (const [dx, dy] of [[1, 1], [1, -1]]) {
            ctx.moveTo(x - dx * size * 0.7, y - dy * size * 0.7);
            ctx.lineTo(x + dx * size * 0.7, y + dy * size * 0.7);
          }
          ctx.stroke();

          const count = Math.min(4096, Math.ceil(seconds * currentSampleRate()));
          let most = 0.01;
          for (let i = 0; i < 4096; i += 3) most = Math.max(most, Math.abs(left[i]), Math.abs(right[i]));
          const wanted = Math.min(10, 0.95 / most);
          zoom.current += (wanted - zoom.current) * Math.min(1, seconds * (wanted < zoom.current ? 25 : 1.2));
          const scale = (size * zoom.current) / 2;
          ctx.fillStyle = tint(ink.glow, 0.8);
          for (let i = 4096 - count; i < 4096; i++) {
            // Turned by 45°, so the middle of the sound points up
            ctx.fillRect(x + (right[i] - left[i]) * scale - 0.6, y - (left[i] + right[i]) * scale - 0.6, 1.3, 1.3);
          }
        }}
      >
        <p aria-hidden className="studio-screen-note absolute left-3 top-2">L</p>
        <p aria-hidden className="studio-screen-note absolute right-3 top-2">R</p>
      </Screen>
      <div ref={bar} title="Near −1, the sides cancel each other out on a speaker that plays only one channel">
        <div className="studio-alike"><i ref={pointer} /></div>
        <div className="mt-1 flex justify-between studio-engraved"><span>−1</span><span>Alike</span><span>+1</span></div>
      </div>
    </div>
  );
}
