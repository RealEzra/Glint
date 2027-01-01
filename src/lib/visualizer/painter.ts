/** Draws the kinds of layers. Each painter keeps its own sparks, stars and rings, so two layers of the same kind don't share them. */
import { averageEnergy, type Colors, rgba } from "@/lib/visualizer/color";
import type { BarStyle } from "@/lib/visualizer/layers";

/** What's the same for all layers in one frame. */
export interface Scene {
  ctx: CanvasRenderingContext2D;
  /** Time since the last frame, where 1 is a frame at 30 FPS. Keeps motion the same speed at any frame rate. */
  step: number;
  /** Null while there's no beat to follow. */
  phase: number | null;
  /** Whether a beat came since the last frame. */
  onBeat: boolean;
  playing: boolean;
}

export interface Spectrum {
  style: Exclude<BarStyle, "plain">;
  count: number;
  mirrored: boolean;
  peaks: boolean;
}

interface EmberParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  colorIdx: number;
  phase: number;
}

interface StarParticle {
  x: number;
  y: number;
  z: number;
  pz: number;
  colorIdx: number;
}

interface PulseRing {
  radius: number;
  speed: number;
  alpha: number;
  lineWidth: number;
  colorIdx: number;
}

const newEmbers = (): EmberParticle[] =>
  Array.from({ length: 96 }, (_, i) => ({
    x: Math.random(),
    y: Math.random(),
    vx: (Math.random() - 0.5) * 0.0014,
    vy: -(0.0008 + Math.random() * 0.0022),
    radius: 2 + Math.random() * 5.2,
    colorIdx: i % 3,
    phase: Math.random() * Math.PI * 2,
  }));

const newStars = (): StarParticle[] =>
  Array.from({ length: 140 }, (_, i) => ({
    x: (Math.random() - 0.5) * 2,
    y: (Math.random() - 0.5) * 2,
    z: Math.random() * 0.95 + 0.05,
    pz: 1,
    colorIdx: i % 3,
  }));

export type Painter = ReturnType<typeof createPainter>;

export function createPainter(scene: Scene) {
  let embers: EmberParticle[] = [];
  let stars: StarParticle[] = [];
  const rings: PulseRing[] = [];
  const peakHolds = new Float32Array(64);
  let smoothBass = 0;
  let lastRingAt = 0;
  let flight = 0;

  const drawSpectrum = (
    w: number,
    h: number,
    bands: number[],
    bass: number,
    colors: Colors,
    intensity: number,
    glowMul: number,
    { style: eqStyle, count: eqBarCount, mirrored: eqMirrored, peaks: eqPeakCaps }: Spectrum,
    offsetY = 0
  ) => {
    const count = Math.max(12, Math.min(64, eqBarCount));
    const gap = Math.max(1.5, Math.min(5, (w / count) * 0.22));
    const barW = Math.max(2, (w - gap * (count + 1)) / count);
    const maxH = (eqStyle === "mirror" ? h * 0.34 : h * 0.56) * intensity;
    const baseY = h * ((eqStyle === "mirror" ? 0.54 : 0.94) + offsetY);

    const glow = scene.ctx.createRadialGradient(w * 0.5, baseY, 10, w * 0.5, baseY, w * 0.55);
    glow.addColorStop(0, rgba(colors[0], (0.22 + bass * 0.32) * glowMul));
    glow.addColorStop(0.55, rgba(colors[1], (0.1 + bass * 0.14) * glowMul));
    glow.addColorStop(1, "rgba(0,0,0,0)");
    scene.ctx.fillStyle = glow;
    scene.ctx.fillRect(0, h * ((eqStyle === "mirror" ? 0.15 : 0.32) + offsetY), w, h * 0.72);

    const levels = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const u = eqMirrored
        ? Math.abs(i - (count - 1) / 2) / Math.max(1, (count - 1) / 2)
        : i / Math.max(1, count - 1);
      const bandPos = u * (bands.length - 1);
      const bandIdx = Math.min(bands.length - 1, Math.floor(bandPos));
      const nextIdx = Math.min(bands.length - 1, bandIdx + 1);
      const frac = bandPos - bandIdx;
      const level = (bands[bandIdx] ?? 0) * (1 - frac) + (bands[nextIdx] ?? 0) * frac;
      levels[i] = level;

      if (level >= peakHolds[i]) peakHolds[i] = level;
      else peakHolds[i] = Math.max(level, peakHolds[i] - 0.016 * scene.step);
    }

    if (eqStyle === "wave") {
      scene.ctx.beginPath();
      scene.ctx.moveTo(0, baseY);
      for (let i = 0; i < count; i++) {
        const x = gap + i * (barW + gap) + barW * 0.5;
        const y = baseY - Math.max(3, levels[i] * maxH);
        if (i === 0) scene.ctx.lineTo(x, y);
        else {
          const prevX = gap + (i - 1) * (barW + gap) + barW * 0.5;
          const prevY = baseY - Math.max(3, levels[i - 1] * maxH);
          const midX = (prevX + x) * 0.5;
          scene.ctx.quadraticCurveTo(prevX, prevY, midX, (prevY + y) * 0.5);
        }
      }
      scene.ctx.lineTo(w, baseY);
      scene.ctx.closePath();

      const grad = scene.ctx.createLinearGradient(0, baseY - maxH, 0, baseY);
      grad.addColorStop(0, rgba(colors[0], 0.65 * glowMul));
      grad.addColorStop(0.55, rgba(colors[1], 0.35 * glowMul));
      grad.addColorStop(1, rgba(colors[2], 0.04));
      scene.ctx.fillStyle = grad;
      scene.ctx.fill();
      scene.ctx.strokeStyle = rgba(colors[0], 0.85 * glowMul);
      scene.ctx.lineWidth = 2;
      scene.ctx.stroke();
      return;
    }

    for (let i = 0; i < count; i++) {
      const u = eqMirrored
        ? Math.abs(i - (count - 1) / 2) / Math.max(1, (count - 1) / 2)
        : i / Math.max(1, count - 1);
      const level = levels[i];
      const barH = Math.max(3, level * maxH);
      const x = gap + i * (barW + gap);
      const c = u < 0.35 ? colors[0] : u < 0.7 ? colors[1] : colors[2];

      if (eqStyle === "segmented") {
        const segH = 4;
        const segGap = 2.5;
        const segStep = segH + segGap;
        const numSegs = Math.max(1, Math.floor(barH / segStep));
        for (let s = 0; s < numSegs; s++) {
          const segY = baseY - (s + 1) * segStep;
          const ratio = s / Math.max(1, Math.floor(maxH / segStep));
          const segColor = ratio > 0.72 ? colors[2] : ratio > 0.38 ? colors[1] : colors[0];
          scene.ctx.fillStyle = rgba(segColor, (0.5 + ratio * 0.45) * glowMul);
          scene.ctx.fillRect(x, segY, barW, segH);
        }
        if (eqPeakCaps) {
          const capY = baseY - Math.max(segH, peakHolds[i] * maxH) - 3;
          scene.ctx.fillStyle = rgba(c, 0.92 * glowMul);
          scene.ctx.fillRect(x, capY, barW, 2.5);
        }
      } else if (eqStyle === "dots") {
        const dotR = Math.max(1.8, Math.min(barW * 0.44, 5));
        const cx = x + barW * 0.5;
        const cy = baseY - barH;
        const trailSteps = Math.max(1, Math.floor(barH / (dotR * 3.1)));
        for (let s = 0; s < trailSteps; s++) {
          const ty = baseY - (s + 0.5) * (dotR * 3.1);
          const alpha = (0.14 + (s / Math.max(1, trailSteps)) * 0.42) * glowMul;
          scene.ctx.fillStyle = rgba(c, alpha);
          scene.ctx.beginPath();
          scene.ctx.arc(cx, ty, dotR * 0.72, 0, Math.PI * 2);
          scene.ctx.fill();
        }
        scene.ctx.fillStyle = rgba(c, 0.95 * glowMul);
        scene.ctx.beginPath();
        scene.ctx.arc(cx, cy, dotR * 1.05, 0, Math.PI * 2);
        scene.ctx.fill();
        if (eqPeakCaps) {
          const capY = baseY - Math.max(4, peakHolds[i] * maxH) - dotR * 1.4;
          scene.ctx.fillStyle = rgba(c, 0.55 * glowMul);
          scene.ctx.beginPath();
          scene.ctx.arc(cx, capY, dotR * 0.65, 0, Math.PI * 2);
          scene.ctx.fill();
        }
      } else if (eqStyle === "mirror") {
        const radius = Math.min(barW * 0.45, 5);
        const grad = scene.ctx.createLinearGradient(0, baseY - barH, 0, baseY + barH);
        grad.addColorStop(0, rgba(c, 0.85 * glowMul));
        grad.addColorStop(0.5, rgba(c, (0.35 + level * 0.35) * glowMul));
        grad.addColorStop(1, rgba(c, 0.85 * glowMul));
        scene.ctx.fillStyle = grad;
        scene.ctx.beginPath();
        scene.ctx.roundRect(x, baseY - barH, barW, barH * 2, radius);
        scene.ctx.fill();
        if (eqPeakCaps) {
          const capOffset = Math.max(4, peakHolds[i] * maxH) + 3;
          scene.ctx.fillStyle = rgba(c, 0.88 * glowMul);
          scene.ctx.fillRect(x, baseY - capOffset, barW, 2);
          scene.ctx.fillRect(x, baseY + capOffset - 2, barW, 2);
        }
      } else {
        const y = baseY - barH;
        const grad = scene.ctx.createLinearGradient(0, y, 0, baseY);
        grad.addColorStop(0, rgba(c, (0.72 + level * 0.25) * glowMul));
        grad.addColorStop(1, rgba(c, 0.1 * glowMul));
        scene.ctx.fillStyle = grad;
        const radius = Math.min(barW * 0.45, 6);
        scene.ctx.beginPath();
        scene.ctx.roundRect(x, y, barW, barH, [radius, radius, 1, 1]);
        scene.ctx.fill();
        if (eqPeakCaps) {
          const capY = baseY - Math.max(4, peakHolds[i] * maxH) - 3.5;
          scene.ctx.fillStyle = rgba(c, 0.9 * glowMul);
          scene.ctx.beginPath();
          scene.ctx.roundRect(x, capY, barW, 2.2, 2);
          scene.ctx.fill();
        }
        scene.ctx.fillStyle = rgba(c, 0.14 * level * glowMul);
        scene.ctx.fillRect(x, baseY + 2, barW, Math.max(0, Math.min(h - baseY - 2, barH * 0.22)));
      }
    }
  };

  const drawWave = (
    w: number,
    h: number,
    bands: number[],
    bass: number,
    energy: number,
    colors: Colors,
    time: number,
    intensity: number,
    density: number,
    glowMul: number,
    lineWidth: number,
    offsetY = 0
  ) => {
    const mid = averageEnergy(bands.slice(5, 9));
    const treble = averageEnergy(bands.slice(11, 15));
    const layerCount = Math.max(2, Math.min(5, Math.round(3 * density)));
    const yShift = offsetY * h;

    const steps = 42;
    for (let l = 0; l < layerCount; l++) {
      const ratio = l / Math.max(1, layerCount - 1);
      const drive = l === 0 ? bass : l === 1 ? mid : treble;
      const amp = (12 + drive * h * (0.21 - ratio * 0.04)) * intensity;
      const freq = 1.5 + l * 0.7;
      const dir = l % 2 === 0 ? 1 : -1;
      const speed = (1.3 + l * 0.55) * dir;
      const yBase = h * (0.58 + ratio * 0.2) + yShift;
      const color = colors[l % 3];
      const alpha = (0.34 - ratio * 0.08) * glowMul;

      scene.ctx.beginPath();
      scene.ctx.moveTo(0, h);
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const x = u * w;
        const bIdx = Math.min(bands.length - 1, Math.floor(u * (bands.length - 1)));
        const localBoost = 0.65 + (bands[bIdx] ?? 0) * 0.9 * intensity;
        const envelope = Math.sin(u * Math.PI);
        const y =
          yBase +
          Math.sin(u * Math.PI * 2 * freq + time * speed) *
            amp *
            localBoost *
            (0.45 + envelope * 0.55);
        scene.ctx.lineTo(x, y);
      }
      scene.ctx.lineTo(w, h);
      scene.ctx.closePath();

      const grad = scene.ctx.createLinearGradient(0, yBase - amp, 0, h);
      grad.addColorStop(0, rgba(color, alpha + energy * 0.22 * glowMul));
      grad.addColorStop(1, rgba(color, 0.02));
      scene.ctx.fillStyle = grad;
      scene.ctx.fill();

      scene.ctx.strokeStyle = rgba(color, (0.42 + energy * 0.35) * glowMul);
      scene.ctx.lineWidth = Math.max(1, lineWidth * 0.72);
      scene.ctx.stroke();
    }
  };

  const drawRings = (
    w: number,
    h: number,
    bass: number,
    energy: number,
    colors: Colors,
    now: number,
    speedMul: number,
    intensity: number,
    density: number,
    glowMul: number,
    lineWidth: number,
    offsetY = 0
  ) => {
    const cx = w * 0.5;
    const cy = h * (0.5 + offsetY);
    const maxR = Math.hypot(cx, cy) * 1.05;
    const maxRings = Math.max(6, Math.min(26, Math.round(14 * density)));
    const minGapMs = Math.max(90, Math.round(190 / density));

    const delta = bass - smoothBass;
    const keep = Math.pow(0.8, scene.step);
    smoothBass = smoothBass * keep + bass * (1 - keep);
    const beatHit = (scene.phase === null ? delta > 0.055 && bass > 0.22 : scene.onBeat && bass > 0.05) && now - lastRingAt > minGapMs;
    const idleHit = scene.phase === null && scene.playing && now - lastRingAt > Math.round(1200 / density);

    if ((beatHit || idleHit) && rings.length < maxRings) {
      lastRingAt = now;
      rings.push({
        radius: Math.min(w, h) * 0.08,
        speed: (1.8 + bass * 5.2 * intensity) * speedMul,
        alpha: (beatHit ? 0.5 + bass * 0.4 : 0.28) * glowMul,
        lineWidth: (beatHit ? lineWidth + bass * 3.5 * intensity : lineWidth * 0.85),
        colorIdx: Math.floor(Math.random() * 3),
      });
    }

    const haloR = Math.min(w, h) * (0.18 + bass * 0.22 * intensity);
    const halo = scene.ctx.createRadialGradient(cx, cy, 4, cx, cy, haloR);
    halo.addColorStop(0, rgba(colors[0], (0.26 + energy * 0.32) * glowMul));
    halo.addColorStop(1, "rgba(0,0,0,0)");
    scene.ctx.fillStyle = halo;
    scene.ctx.beginPath();
    scene.ctx.arc(cx, cy, haloR, 0, Math.PI * 2);
    scene.ctx.fill();

    for (let i = rings.length - 1; i >= 0; i--) {
      const ring = rings[i];
      ring.radius += ring.speed * scene.step;
      const life = 1 - ring.radius / maxR;
      if (life <= 0) {
        rings.splice(i, 1);
        continue;
      }
      scene.ctx.beginPath();
      scene.ctx.arc(cx, cy, ring.radius, 0, Math.PI * 2);
      scene.ctx.strokeStyle = rgba(colors[ring.colorIdx], ring.alpha * life * life);
      scene.ctx.lineWidth = Math.max(0.8, ring.lineWidth * life);
      scene.ctx.stroke();
    }
  };

  const drawEmbers = (
    w: number,
    h: number,
    bass: number,
    energy: number,
    colors: Colors,
    time: number,
    speedMul: number,
    intensity: number,
    density: number,
    glowMul: number,
    offsetY = 0
  ) => {
    if (!embers.length) embers = newEmbers();
    const activeCount = Math.max(12, Math.min(embers.length, Math.round(42 * density)));
    const velMul = (scene.playing ? 1 + bass * 3.8 * intensity : 0.3) * speedMul * scene.step;

    for (let i = 0; i < activeCount; i++) {
      const p = embers[i];
      p.x += p.vx * velMul + Math.sin(time * 1.1 + p.phase) * 0.0005 * speedMul * scene.step;
      p.y += p.vy * velMul;

      if (p.y < -0.08) {
        p.y = 1.08;
        p.x = Math.random();
      }
      if (p.x < -0.06) p.x = 1.06;
      if (p.x > 1.06) p.x = -0.06;

      const px = p.x * w;
      const py = (p.y + offsetY) * h;
      const r = p.radius * (0.85 + bass * 1.15 * intensity);
      const c = colors[p.colorIdx];
      const alpha = Math.min(0.92, (0.24 + energy * 0.55) * glowMul);

      const g = scene.ctx.createRadialGradient(px, py, 0, px, py, r * 2.4);
      g.addColorStop(0, rgba(c, alpha));
      g.addColorStop(0.5, rgba(c, alpha * 0.35));
      g.addColorStop(1, "rgba(0,0,0,0)");
      scene.ctx.fillStyle = g;
      scene.ctx.beginPath();
      scene.ctx.arc(px, py, r * 2.4, 0, Math.PI * 2);
      scene.ctx.fill();
    }
  };

  const drawRadial = (
    w: number,
    h: number,
    bands: number[],
    bass: number,
    colors: Colors,
    time: number,
    intensity: number,
    density: number,
    glowMul: number,
    lineWidth: number,
    offsetY = 0
  ) => {
    const cx = w * 0.5;
    const cy = h * (0.5 + offsetY);
    const baseR = Math.min(w, h) * (0.22 + bass * 0.06 * intensity);
    const maxLen = Math.min(w, h) * 0.24 * intensity;
    const count = Math.max(20, Math.min(96, Math.round(48 * density)));
    const rot = time * 0.25;

    // Soft center glow
    const halo = scene.ctx.createRadialGradient(cx, cy, baseR * 0.4, cx, cy, baseR + maxLen);
    halo.addColorStop(0, rgba(colors[0], (0.22 + bass * 0.25) * glowMul));
    halo.addColorStop(0.6, rgba(colors[1], 0.08 * glowMul));
    halo.addColorStop(1, "rgba(0,0,0,0)");
    scene.ctx.fillStyle = halo;
    scene.ctx.beginPath();
    scene.ctx.arc(cx, cy, baseR + maxLen, 0, Math.PI * 2);
    scene.ctx.fill();

    scene.ctx.lineCap = "round";
    for (let i = 0; i < count; i++) {
      const u = i / count;
      const mirrorU = u <= 0.5 ? u * 2 : (1 - u) * 2;
      const bIdx = Math.min(bands.length - 1, Math.floor(mirrorU * (bands.length - 1)));
      const val = bands[bIdx] ?? 0;
      const len = Math.max(4, val * maxLen);
      const angle = u * Math.PI * 2 + rot;
      const x1 = cx + Math.cos(angle) * baseR;
      const y1 = cy + Math.sin(angle) * baseR;
      const x2 = cx + Math.cos(angle) * (baseR + len);
      const y2 = cy + Math.sin(angle) * (baseR + len);
      const c = mirrorU < 0.35 ? colors[0] : mirrorU < 0.7 ? colors[1] : colors[2];

      scene.ctx.strokeStyle = rgba(c, (0.45 + val * 0.5) * glowMul);
      scene.ctx.lineWidth = Math.max(1.5, lineWidth);
      scene.ctx.beginPath();
      scene.ctx.moveTo(x1, y1);
      scene.ctx.lineTo(x2, y2);
      scene.ctx.stroke();
    }

    // Inner halo ring
    scene.ctx.strokeStyle = rgba(colors[0], (0.4 + bass * 0.45) * glowMul);
    scene.ctx.lineWidth = Math.max(1.2, lineWidth * 0.7);
    scene.ctx.beginPath();
    scene.ctx.arc(cx, cy, baseR - 2, 0, Math.PI * 2);
    scene.ctx.stroke();
  };

  const drawStarfield = (
    w: number,
    h: number,
    bass: number,
    energy: number,
    colors: Colors,
    speedMul: number,
    intensity: number,
    density: number,
    glowMul: number,
    lineWidth: number,
    offsetY = 0
  ) => {
    const cx = w * 0.5;
    const cy = h * (0.5 + offsetY);
    if (!stars.length) stars = newStars();
    const activeCount = Math.max(24, Math.min(stars.length, Math.round(76 * density)));
    const warpSpeed = (scene.playing ? 0.008 + (bass * 0.035 + energy * 0.015) * intensity : 0.002) * speedMul * scene.step;

    scene.ctx.lineCap = "round";
    for (let i = 0; i < activeCount; i++) {
      const s = stars[i];
      s.pz = s.z;
      s.z -= warpSpeed;
      if (s.z <= 0.02) {
        s.x = (Math.random() - 0.5) * 2;
        s.y = (Math.random() - 0.5) * 2;
        s.z = 1;
        s.pz = 1;
      }
      const sx = cx + (s.x / s.z) * w * 0.45;
      const sy = cy + (s.y / s.z) * h * 0.45;
      const px = cx + (s.x / s.pz) * w * 0.45;
      const py = cy + (s.y / s.pz) * h * 0.45;

      if (sx < -20 || sx > w + 20 || sy < -20 || sy > h + 20) {
        s.z = 1;
        s.pz = 1;
        continue;
      }

      const depthAlpha = Math.min(1, (1 - s.z) * 1.15) * glowMul;
      const c = colors[s.colorIdx];
      scene.ctx.strokeStyle = rgba(c, depthAlpha * 0.85);
      scene.ctx.lineWidth = Math.max(1, (1 - s.z) * lineWidth * 1.35);
      scene.ctx.beginPath();
      scene.ctx.moveTo(px, py);
      scene.ctx.lineTo(sx, sy);
      scene.ctx.stroke();
    }
  };

  const drawNeonGrid = (
    w: number,
    h: number,
    bands: number[],
    bass: number,
    colors: Colors,
    time: number,
    speedMul: number,
    intensity: number,
    density: number,
    glowMul: number,
    lineWidth: number,
    offsetY = 0
  ) => {
    const horizonY = h * (0.54 + offsetY);
    const cx = w * 0.5;

    // Retro horizon sun glow
    const sunR = Math.min(w, h) * (0.16 + bass * 0.06 * intensity);
    const sunGrad = scene.ctx.createRadialGradient(cx, horizonY - sunR * 0.2, 4, cx, horizonY - sunR * 0.2, sunR * 1.7);
    sunGrad.addColorStop(0, rgba(colors[0], (0.5 + bass * 0.35) * glowMul));
    sunGrad.addColorStop(0.55, rgba(colors[1], 0.2 * glowMul));
    sunGrad.addColorStop(1, "rgba(0,0,0,0)");
    scene.ctx.fillStyle = sunGrad;
    scene.ctx.beginPath();
    scene.ctx.arc(cx, horizonY - sunR * 0.2, sunR * 1.7, 0, Math.PI * 2);
    scene.ctx.fill();

    // The skyline follows the sound
    scene.ctx.beginPath();
    const segs = 32;
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const x = u * w;
      const bIdx = Math.min(bands.length - 1, Math.floor(Math.abs(u - 0.5) * 2 * (bands.length - 1)));
      const amp = (bands[bIdx] ?? 0) * h * 0.2 * intensity;
      const y = horizonY - amp * Math.sin(u * Math.PI);
      if (i === 0) scene.ctx.moveTo(x, y);
      else scene.ctx.lineTo(x, y);
    }
    scene.ctx.strokeStyle = rgba(colors[1], 0.78 * glowMul);
    scene.ctx.lineWidth = Math.max(1.2, lineWidth * 0.85);
    scene.ctx.stroke();

    // Perspective vertical grid lines
    const vLines = Math.max(8, Math.min(28, Math.round(14 * density)));
    scene.ctx.strokeStyle = rgba(colors[0], 0.34 * glowMul);
    scene.ctx.lineWidth = Math.max(0.8, lineWidth * 0.5);
    for (let i = -vLines; i <= vLines; i++) {
      const topX = cx + i * (w / (vLines * 2.2));
      const botX = cx + i * (w / (vLines * 0.48));
      scene.ctx.beginPath();
      scene.ctx.moveTo(topX, horizonY);
      scene.ctx.lineTo(botX, h);
      scene.ctx.stroke();
    }

    // Scrolling horizontal perspective lines
    const hLines = Math.max(5, Math.min(18, Math.round(9 * density)));
    const scroll = (time * 0.65 * speedMul) % 1;
    for (let i = 0; i < hLines; i++) {
      const raw = (i + scroll) / hLines;
      const p = raw * raw; // perspective foreshortening
      const y = horizonY + p * (h - horizonY);
      scene.ctx.strokeStyle = rgba(colors[2], (0.14 + p * 0.48) * glowMul);
      scene.ctx.beginPath();
      scene.ctx.moveTo(0, y);
      scene.ctx.lineTo(w, y);
      scene.ctx.stroke();
    }
  };

  const drawPlasmaOrb = (
    w: number,
    h: number,
    bands: number[],
    bass: number,
    colors: Colors,
    time: number,
    intensity: number,
    density: number,
    glowMul: number,
    lineWidth: number,
    offsetY = 0
  ) => {
    const cx = w * 0.5;
    const cy = h * (0.5 + offsetY);
    const baseR = Math.min(w, h) * (0.21 + bass * 0.08 * intensity);
    const lobes = Math.max(18, Math.min(64, Math.round(32 * density)));

    for (let shell = 0; shell < 3; shell++) {
      const shellScale = 1 + shell * 0.16;
      const c = colors[shell % 3];
      scene.ctx.beginPath();
      for (let i = 0; i <= lobes; i++) {
        const u = i / lobes;
        const angle = u * Math.PI * 2;
        const bIdx = Math.min(bands.length - 1, Math.floor((i % lobes) / lobes * bands.length));
        const val = bands[bIdx] ?? 0;
        const wobble =
          Math.sin(angle * (3 + shell) + time * (1.6 - shell * 0.4)) * 10 * intensity +
          val * baseR * 0.55 * intensity;
        const r = baseR * shellScale + wobble;
        const x = cx + Math.cos(angle) * r;
        const y = cy + Math.sin(angle) * r;
        if (i === 0) scene.ctx.moveTo(x, y);
        else scene.ctx.lineTo(x, y);
      }
      scene.ctx.closePath();

      const grad = scene.ctx.createRadialGradient(cx, cy, baseR * 0.15, cx, cy, baseR * shellScale * 1.45);
      grad.addColorStop(0, rgba(c, (0.34 - shell * 0.08) * glowMul));
      grad.addColorStop(1, rgba(c, 0.02));
      scene.ctx.fillStyle = grad;
      scene.ctx.fill();

      scene.ctx.strokeStyle = rgba(c, (0.68 - shell * 0.16) * glowMul);
      scene.ctx.lineWidth = Math.max(1.2, lineWidth * (1 - shell * 0.2));
      scene.ctx.stroke();
    }
  };

  /** The older, simpler bars of custom visualizers. */
  const drawPlainBars = (w: number, h: number, bands: number[], color: Colors[0], intensity: number, count: number, mirrored: boolean, alpha: number, offsetY: number) => {
    const gap = Math.max(1.5, (w / count) * 0.22);
    const barW = Math.max(2, (w - gap * (count + 1)) / count);
    const baseY = h * (0.75 + offsetY);
    for (let i = 0; i < count; i++) {
      const u = mirrored ? Math.abs(i - (count - 1) / 2) / Math.max(1, (count - 1) / 2) : i / Math.max(1, count - 1);
      const level = bands[Math.floor(u * (bands.length - 1))] ?? 0;
      const barH = Math.max(3, level * h * 0.42 * intensity);
      scene.ctx.fillStyle = rgba(color, alpha * (0.5 + level * 0.5));
      scene.ctx.beginPath();
      scene.ctx.roundRect(gap + i * (barW + gap), baseY - barH, barW, barH, Math.min(barW * 0.45, 5));
      scene.ctx.fill();
    }
  };

  const drawLine = (w: number, h: number, bands: number[], colors: Colors, time: number, intensity: number, points: number, mirrored: boolean, alpha: number, lineWidth: number, offsetY: number) => {
    const y0 = h * (0.5 + offsetY);
    const count = Math.max(6, points);
    const heights = Array.from({ length: count + 1 }, (_, i) => {
      const u = i / count;
      const at = (mirrored ? Math.abs(u - 0.5) * 2 : u) * (bands.length - 1);
      const low = Math.floor(at);
      const level = (bands[low] ?? 0) * (1 - at + low) + (bands[low + 1] ?? 0) * (at - low);
      // Every other point goes down, so it swings around the middle like a string
      const side = i % 2 ? -1 : 1;
      return side * level * h * 0.3 * intensity * Math.sin(u * Math.PI) + Math.sin(u * 9 + time * 1.6) * h * 0.008;
    });
    const trace = (flip: number) => {
      scene.ctx.beginPath();
      scene.ctx.moveTo(0, y0 + heights[0] * flip);
      for (let i = 1; i < count; i++) {
        const x = (i / count) * w;
        const next = ((i + 1) / count) * w;
        scene.ctx.quadraticCurveTo(x, y0 + heights[i] * flip, (x + next) / 2, y0 + ((heights[i] + heights[i + 1]) / 2) * flip);
      }
      scene.ctx.lineTo(w, y0 + heights[count] * flip);
    };
    const across = scene.ctx.createLinearGradient(0, 0, w, 0);
    colors.forEach((c, i) => across.addColorStop(i / 2, rgba(c, alpha)));
    scene.ctx.strokeStyle = across;
    scene.ctx.lineJoin = "round";
    for (const flip of mirrored ? [1, -1] : [1]) {
      trace(flip);
      // A wide, faint line under the sharp one makes it glow
      scene.ctx.globalAlpha = 0.22;
      scene.ctx.lineWidth = lineWidth * 4;
      scene.ctx.stroke();
      scene.ctx.globalAlpha = 1;
      scene.ctx.lineWidth = Math.max(1, lineWidth);
      scene.ctx.stroke();
    }
  };

  const outline = (cx: number, cy: number, radius: number, sides: number, turn: number) => {
    scene.ctx.beginPath();
    if (sides >= 12) scene.ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    else {
      for (let i = 0; i < sides; i++) {
        const angle = turn - Math.PI / 2 + (i / sides) * Math.PI * 2;
        scene.ctx.lineTo(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
      }
    }
    scene.ctx.closePath();
  };

  const drawShape = (w: number, h: number, bands: number[], energy: number, colors: Colors, time: number, intensity: number, density: number, sides: number, alpha: number, lineWidth: number, offsetY: number) => {
    const [cx, cy] = [w * 0.5, h * (0.5 + offsetY)];
    const outlines = Math.max(1, Math.min(8, Math.round(density / 8)));
    const base = Math.min(w, h) * 0.2;
    scene.ctx.lineJoin = "round";
    for (let i = outlines - 1; i >= 0; i--) {
      const level = bands[Math.floor((i / outlines) * bands.length)] ?? 0;
      const radius = base * (1 + i * 0.22) + level * base * 0.9 * intensity;
      const color = colors[i % 3];
      outline(cx, cy, radius, sides, time * 0.12 * (i % 2 ? -1 : 1));
      if (i === 0) {
        const fill = scene.ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
        fill.addColorStop(0, rgba(color, 0.05 * alpha));
        fill.addColorStop(1, rgba(color, (0.18 + energy * 0.3) * alpha));
        scene.ctx.fillStyle = fill;
        scene.ctx.fill();
      }
      const fade = 1 - i / (outlines + 1);
      scene.ctx.strokeStyle = rgba(color, 0.2 * fade * alpha);
      scene.ctx.lineWidth = lineWidth * 4;
      scene.ctx.stroke();
      scene.ctx.strokeStyle = rgba(color, (0.55 + level * 0.45) * fade * alpha);
      scene.ctx.lineWidth = Math.max(1, lineWidth);
      scene.ctx.stroke();
    }
  };

  const drawTunnel = (w: number, h: number, bands: number[], energy: number, colors: Colors, time: number, speed: number, intensity: number, density: number, sides: number, alpha: number, lineWidth: number, offsetY: number) => {
    const [cx, cy] = [w * 0.5, h * (0.5 + offsetY)];
    const outlines = Math.max(4, Math.min(20, Math.round(density / 3)));
    flight += (scene.playing ? 0.012 + energy * 0.03 * intensity : 0.004) * speed * scene.step;
    const far = Math.hypot(w, h) * 0.62;
    scene.ctx.lineJoin = "round";
    for (let i = 0; i < outlines; i++) {
      const at = i / outlines + (flight % 1);
      const depth = at % 1;
      // Keeps each outline's color while it flies past
      const color = colors[(((i - Math.floor(at) * outlines - Math.floor(flight) * outlines) % 3) + 3) % 3];
      const level = bands[Math.floor((1 - depth) * (bands.length - 1))] ?? 0;
      outline(cx, cy, far * depth ** 2.4 * (1 + level * 0.35 * intensity) + 2, sides, time * 0.1 + depth * 0.9);
      const fade = Math.min(1, depth * 3) * Math.min(1, (1 - depth) * 4);
      scene.ctx.strokeStyle = rgba(color, (0.35 + level * 0.65) * fade * alpha);
      scene.ctx.lineWidth = Math.max(0.8, lineWidth * (0.3 + depth * 2));
      scene.ctx.stroke();
    }
  };

  const drawDots = (w: number, h: number, bands: number[], colors: Colors, time: number, intensity: number, density: number, alpha: number, offsetY: number) => {
    const cols = Math.max(8, Math.min(36, Math.round(density * 0.6)));
    const cell = w / cols;
    const rows = Math.min(48, Math.ceil(h / cell));
    const top = (h - rows * cell) / 2;
    const cy = h * (0.5 + offsetY);
    const far = Math.hypot(w, h) / 2;
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const x = (col + 0.5) * cell;
        const y = top + (row + 0.5) * cell;
        // Bass is in the middle and treble at the edges
        const away = Math.min(1, Math.hypot(x - w / 2, y - cy) / far);
        const level = bands[Math.floor(away * (bands.length - 1))] ?? 0;
        const ripple = 0.5 + 0.5 * Math.sin(away * 14 - time * 3);
        const lit = Math.min(1, level * (0.45 + ripple * 0.75) * intensity);
        scene.ctx.fillStyle = rgba(colors[away < 0.33 ? 0 : away < 0.66 ? 1 : 2], (0.06 + lit * 0.9) * alpha);
        scene.ctx.beginPath();
        scene.ctx.arc(x, y, cell * (0.09 + lit * 0.3), 0, Math.PI * 2);
        scene.ctx.fill();
      }
    }
  };

  const drawBlobs = (w: number, h: number, bands: number[], colors: Colors, time: number, intensity: number, density: number, alpha: number, offsetY: number) => {
    const count = Math.max(2, Math.min(12, Math.round(density / 5)));
    for (let i = 0; i < count; i++) {
      const level = bands[Math.floor((i / count) * bands.length)] ?? 0;
      // Golden angle steps keep them from lining up
      const seed = i * 2.4;
      const x = w * (0.5 + 0.4 * Math.sin(time * (0.21 + (i % 3) * 0.05) + seed));
      const y = h * (0.5 + offsetY + 0.36 * Math.cos(time * (0.17 + (i % 4) * 0.04) + seed * 1.7));
      const radius = Math.min(w, h) * (0.16 + (i % 3) * 0.05) * (1 + level * 0.9 * intensity);
      const glow = scene.ctx.createRadialGradient(x, y, 0, x, y, radius);
      glow.addColorStop(0, rgba(colors[i % 3], (0.4 + level * 0.45) * alpha));
      glow.addColorStop(0.55, rgba(colors[i % 3], (0.18 + level * 0.2) * alpha));
      glow.addColorStop(1, rgba(colors[i % 3], 0));
      scene.ctx.fillStyle = glow;
      scene.ctx.beginPath();
      scene.ctx.arc(x, y, radius, 0, Math.PI * 2);
      scene.ctx.fill();
    }
  };

  return {
    drawSpectrum, drawWave, drawRings, drawEmbers, drawRadial, drawStarfield, drawNeonGrid, drawPlasmaOrb,
    drawPlainBars, drawLine, drawShape, drawTunnel, drawDots, drawBlobs,
  };
}
