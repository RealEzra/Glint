export interface ExtractedOklch {
  l: number;
  c: number;
  h: number;
  hex: string;
}

const colorCache = new Map<string, ExtractedOklch>();

function srgbToLinear(v: number): number {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    "#" +
    [clamp(r), clamp(g), clamp(b)]
      .map((x) => x.toString(16).padStart(2, "0"))
      .join("")
  );
}

function rgbToOklch(r: number, g: number, b: number): { l: number; c: number; h: number } {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);

  const l_ = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m_ = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s_ = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);

  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
  const a = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
  const bVal = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;

  const C = Math.sqrt(a * a + bVal * bVal);
  let H = (Math.atan2(bVal, a) * 180) / Math.PI;
  if (H < 0) H += 360;

  return { l: L, c: C, h: H };
}

export function extractDominantColor(url: string): Promise<ExtractedOklch | null> {
  const cached = colorCache.get(url);
  if (cached) return Promise.resolve(cached);

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const size = 24;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;

        const bucketWeight = new Float64Array(36);
        const sumCos = new Float64Array(36);
        const sumSin = new Float64Array(36);
        const sumC = new Float64Array(36);
        const sumL = new Float64Array(36);
        const sumR = new Float64Array(36);
        const sumG = new Float64Array(36);
        const sumB = new Float64Array(36);

        let fallbackL = 0;
        let fallbackCount = 0;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const { l, c, h } = rgbToOklch(r, g, b);
          fallbackL += l;
          fallbackCount++;

          if (l < 0.14 || l > 0.94 || c < 0.03) continue;
          const lightnessScore = 1 - Math.abs(l - 0.6) * 1.1;
          const weight = (c * c + 0.002) * Math.max(0.2, lightnessScore);
          const bucket = Math.floor(h / 10) % 36;
          const rad = (h * Math.PI) / 180;

          bucketWeight[bucket] += weight;
          sumCos[bucket] += Math.cos(rad) * weight;
          sumSin[bucket] += Math.sin(rad) * weight;
          sumC[bucket] += c * weight;
          sumL[bucket] += l * weight;
          sumR[bucket] += r * weight;
          sumG[bucket] += g * weight;
          sumB[bucket] += b * weight;
        }

        let bestBucket = -1;
        let bestScore = 0;
        for (let b = 0; b < 36; b++) {
          if (bucketWeight[b] > bestScore) {
            bestScore = bucketWeight[b];
            bestBucket = b;
          }
        }

        let result: ExtractedOklch;
        if (bestBucket === -1 || bestScore === 0) {
          const avgL = fallbackCount > 0 ? fallbackL / fallbackCount : 0.6;
          result = { l: avgL, c: 0.015, h: 260, hex: "#a1a1aa" };
        } else {
          const w = bucketWeight[bestBucket];
          let avgH = (Math.atan2(sumSin[bestBucket], sumCos[bestBucket]) * 180) / Math.PI;
          if (avgH < 0) avgH += 360;
          result = {
            l: sumL[bestBucket] / w,
            c: sumC[bestBucket] / w,
            h: Math.round(avgH * 10) / 10,
            hex: rgbToHex(sumR[bestBucket] / w, sumG[bestBucket] / w, sumB[bestBucket] / w),
          };
        }

        colorCache.set(url, result);
        resolve(result);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

let activeColorRaf = 0;
let currentAppliedOklch: { l: number; c: number; h: number } | null = null;

function lerpHue(from: number, to: number, t: number): number {
  const diff = ((((to - from) % 360) + 540) % 360) - 180;
  return (((from + diff * t) % 360) + 360) % 360;
}

export function applyDynamicAlbumColor(color: ExtractedOklch, isDark: boolean) {
  const root = document.documentElement;
  const targetH = color.h;
  const isNeutral = color.c < 0.025;
  const targetC = isNeutral ? 0.015 : Math.max(0.09, Math.min(isDark ? 0.25 : 0.22, color.c * 1.12));
  const targetL = isDark
    ? Math.max(0.62, Math.min(0.82, color.l < 0.55 ? color.l + 0.22 : color.l))
    : Math.max(0.42, Math.min(0.58, color.l > 0.6 ? color.l - 0.2 : color.l));

  const writeVars = (l: number, c: number, h: number) => {
    const hStr = h.toFixed(1);
    const fg = l > 0.67 ? `oklch(0.14 0.03 ${hStr})` : `oklch(0.985 0.008 ${hStr})`;
    root.style.setProperty("--accent-hue", hStr);
    root.style.setProperty("--primary", `oklch(${l.toFixed(3)} ${c.toFixed(3)} ${hStr})`);
    root.style.setProperty("--primary-foreground", fg);
    root.style.setProperty("--ring", `oklch(${l.toFixed(3)} ${c.toFixed(3)} ${hStr})`);
  };

  if (activeColorRaf) {
    window.cancelAnimationFrame(activeColorRaf);
    activeColorRaf = 0;
  }

  if (!currentAppliedOklch || typeof window === "undefined") {
    currentAppliedOklch = { l: targetL, c: targetC, h: targetH };
    writeVars(targetL, targetC, targetH);
    return;
  }

  const start = { ...currentAppliedOklch };
  const startTime = performance.now();
  const durationMs = 850;

  const step = (now: number) => {
    const rawT = Math.min(1, (now - startTime) / durationMs);
    // Smooth cubic ease-out
    const eased = 1 - Math.pow(1 - rawT, 3);
    const l = start.l + (targetL - start.l) * eased;
    const c = start.c + (targetC - start.c) * eased;
    const h = lerpHue(start.h, targetH, eased);

    currentAppliedOklch = { l, c, h };
    writeVars(l, c, h);

    if (rawT < 1) {
      activeColorRaf = window.requestAnimationFrame(step);
    } else {
      activeColorRaf = 0;
    }
  };

  activeColorRaf = window.requestAnimationFrame(step);
}
