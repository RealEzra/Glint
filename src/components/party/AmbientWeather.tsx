import { type CSSProperties, useEffect, useRef, useState } from "react";
import { InBackdrop } from "@/components/party/InBackdrop";
import { Met, useMet } from "@/components/party/Met";
import { NewYear } from "@/components/party/NewYear";
import { useToday } from "@/hooks/useToday";
import { calendarNow } from "@/lib/clock";
import { useSummon } from "@/lib/party/summon";
import { startCalmLoop } from "@/lib/calmLoop";
import { useReducedMotion } from "@/lib/motion";
import { isSkyHidden } from "@/lib/party/freeSky";
import { STAR_PATH } from "@/lib/party/star";
import { starFalls, type Weather, weatherFor } from "@/lib/party/surprises";
import { isAndroidRuntime, isDemoMode, isHandheld, isTauriRuntime } from "@/lib/runtime";
import { isTvBrowser } from "@/lib/tv";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

const FLAKES = 42;
const SPARKLES = 26;
const DROPS = 90;
/** Soft and small, so more pixels than this wouldn't be seen. */
const MAX_SHARPNESS = 1.5;

const between = (from: number, to: number) => from + Math.random() * (to - from);

/** Places are parts of the width and height, sizes are CSS pixels, and `at` is how far along it is, from 0 to 1. */
interface Bit {
  x: number;
  y: number;
  size: number;
  seconds: number;
  at: number;
  opacity: number;
  sway: number;
}

/** It starts somewhere along its way down, so the snow is already there when it appears. */
function flake(): Bit {
  const size = between(2.5, 7);
  return { x: between(-0.04, 1), y: 0, size, seconds: between(15, 27) - size, at: Math.random(), opacity: between(0.4, 0.85), sway: between(-0.06, 0.06) };
}

function sparkle(): Bit {
  return { x: between(0.02, 0.97), y: between(0.03, 0.92), size: between(7, 18), seconds: between(5, 10), at: -between(0, 0.8), opacity: 0.8, sway: 0 };
}

/** Far drops are shorter, slower and paler. */
function drop(): Bit {
  const near = Math.random() ** 1.6;
  return { x: between(0, 1.12), y: 0, size: 11 + near * 19, seconds: 1.35 - near * 0.65, at: Math.random(), opacity: 0.14 + near * 0.26, sway: -0.05 };
}

const MAKE = { snow: () => Array.from({ length: FLAKES }, flake), sparkle: () => Array.from({ length: SPARKLES }, sparkle), rain: () => Array.from({ length: DROPS }, drop) };

/** One soft flake to copy, on a light background with a shadow because white alone wouldn't show. */
function flakePicture(light: boolean): HTMLCanvasElement {
  const picture = document.createElement("canvas");
  picture.width = picture.height = 32;
  const ctx = picture.getContext("2d");
  if (!ctx) return picture;
  const soft = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  const stops: [number, string][] = light
    ? [[0, "#fff"], [0.46, "#fff"], [0.52, "rgb(110 140 185 / 0.5)"], [1, "rgb(110 140 185 / 0)"]]
    : [[0, "#fff"], [0.35, "#fff"], [1, "rgb(255 255 255 / 0)"]];
  for (const [at, color] of stops) soft.addColorStop(at, color);
  ctx.fillStyle = soft;
  ctx.fillRect(0, 0, 32, 32);
  return picture;
}

/** Snow in December, rain with songs about it, and sparkles on New Year's Day. */
export function AmbientWeather({ open }: { open: boolean }) {
  const reduced = useReducedMotion();
  const calm = useAppStore((s) => s.animationPreset === "minimal");
  useToday();
  const title = usePlayerStore((s) => s.track?.title);
  const weather = weatherFor(calendarNow(), title);
  if (!open || !weather || reduced || calm) return null;
  return (
    <InBackdrop>
      <div aria-hidden data-weather={weather} className="party-over party-weather">
        <WeatherCanvas key={weather} weather={weather} />
      </div>
    </InBackdrop>
  );
}

/** The same on TVs and in the web player, unless Small surprises are off on the computer. */
export function ScreenWeather() {
  const own = useAppStore((s) => s.surprises);
  const computer = usePlayerStore((s) => s.computerSurprises);
  const on = isTauriRuntime() || isDemoMode() ? own : computer;
  return (
    <>
      <AmbientWeather open={on} />
      <NewYear open={on} />
    </>
  );
}

/** Phones and TVs draw it less often, since it moves slowly anyway. */
const isWeak = () => isAndroidRuntime() || isTvBrowser(navigator.userAgent) || isHandheld(navigator.userAgent, navigator.maxTouchPoints);

/** Everything on one canvas. As an element of its own, each flake kept a phone busy at every refresh. */
function WeatherCanvas({ weather }: { weather: NonNullable<Weather> }) {
  useMet(weather === "sparkle" ? "newyear" : weather);
  const ref = useRef<HTMLCanvasElement | null>(null);
  const [bits] = useState(() => MAKE[weather]());
  const light = useAppStore((s) => s.theme === "light");
  // On phones it stands still with the music, so a paused song costs nothing
  const moves = usePlayerStore((s) => s.isPlaying) || !isWeak();

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const picture = flakePicture(light);
    const star = new Path2D(STAR_PATH);
    let scale = 1;

    const draw = () => {
      const { width: w, height: h } = canvas;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, w, h);
      for (const { x, y, size, at, opacity, sway } of bits) {
        if (at < 0) continue;
        const wide = size * scale;
        if (weather === "snow") {
          // The shadow on a light background goes past the flake
          const around = light ? wide * 2 : wide;
          ctx.globalAlpha = opacity;
          ctx.drawImage(picture, (x + sway * Math.sin(at * Math.PI * 1.7)) * w - around / 2, (at * 1.08 - 0.04) * h - around / 2, around, around);
          continue;
        }
        if (weather === "rain") {
          // Along the way it falls, with the wind
          const [left, top] = [(x + sway * at) * w, (at * 1.1 - 0.06) * h];
          ctx.globalAlpha = opacity;
          ctx.lineWidth = (0.7 + size / 38) * scale;
          ctx.strokeStyle = light ? "rgb(70 98 140)" : "rgb(205 220 245)";
          ctx.beginPath();
          ctx.moveTo(left, top);
          ctx.lineTo(left + (sway * w * wide) / h, top + wide);
          ctx.stroke();
          continue;
        }
        const glow = Math.sin(at * Math.PI) ** 2;
        const big = (wide / 24) * (0.4 + 0.6 * glow);
        ctx.setTransform(big, 0, 0, big, x * w + wide / 2, y * h + wide / 2);
        ctx.rotate(((at < 0.5 ? glow : 2 - glow) * Math.PI) / 4);
        ctx.translate(-12, -12);
        ctx.globalAlpha = opacity * glow;
        ctx.fillStyle = light ? "oklch(0.7 0.13 80)" : "oklch(0.93 0.08 90)";
        ctx.fill(star);
      }
    };

    const fit = () => {
      scale = Math.min(MAX_SHARPNESS, window.devicePixelRatio || 1);
      canvas.width = Math.round(canvas.clientWidth * scale);
      canvas.height = Math.round(canvas.clientHeight * scale);
      draw();
    };
    const size = new ResizeObserver(fit);
    size.observe(canvas);

    let last = performance.now();
    const gap = isWeak() ? 1000 / 30 : 1000 / 60;
    const stop = moves
      ? startCalmLoop(() => gap, (now) => {
          // Goes on from where it was after the page was hidden
          const passed = Math.min(0.1, Math.max(0, (now - last) / 1000));
          last = now;
          for (const bit of bits) {
            bit.at += passed / bit.seconds;
            if (bit.at < 1) continue;
            bit.at -= 1;
            // Or the same drops would come down again and again
            if (weather === "rain") bit.x = between(0, 1.12);
          }
          draw();
        })
      : undefined;
    return () => {
      size.disconnect();
      stop?.();
    };
  }, [bits, weather, light, moves]);

  return <canvas ref={ref} className="absolute inset-0 h-full w-full" />;
}

/** Late at night, a shooting star crosses the Ambient player once in a while. */
export function ShootingStar({ open }: { open: boolean }) {
  const reduced = useReducedMotion();
  const calm = useAppStore((s) => s.animationPreset === "minimal");
  const falls = open && !reduced && !calm;
  const [star, setStar] = useState<{ id: number; front: boolean; style: CSSProperties } | null>(null);
  const fall = () => setStar({ id: Date.now(), front: isSkyHidden(), style: { left: `${between(35, 80)}%`, top: `${between(4, 22)}%` } });
  useSummon("star", fall);
  useEffect(() => {
    if (!falls) return setStar(null);
    const timer = window.setInterval(() => {
      if (!document.hidden && starFalls(calendarNow(), Math.random())) fall();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [falls]);
  if (!star) return null;
  return (
    <InBackdrop front={star.front}>
      <div aria-hidden data-front={star.front} className="party-over">
        <Met id="star" />
        <span key={star.id} className="party-star" style={star.style} onAnimationEnd={() => setStar(null)} />
      </div>
    </InBackdrop>
  );
}
