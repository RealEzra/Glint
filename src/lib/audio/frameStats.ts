export type VisualizerFps = "30" | "60" | "max";

/** Decides which screen refreshes to draw on, so the average matches the limit on any display. */
export class FrameLimiter {
  private nextAt = 0;

  due(now: number, limit: VisualizerFps | "15"): boolean {
    if (limit === "max") return true;
    const gap = 1000 / Number(limit);
    // Refreshes arrive slightly early or late
    if (now < this.nextAt - 2) return false;
    // Keep to the rhythm, but start over after a pause instead of catching up
    this.nextAt = now - this.nextAt > gap ? now + gap : this.nextAt + gap;
    return true;
  }
}

export interface FrameStats {
  fps: number;
  /** Average time spent drawing one frame. */
  drawMs: number;
  /** The longest wait between two frames. */
  slowestMs: number;
  width: number;
  height: number;
}

const WINDOW_MS = 1000;

/** Measures the last second of drawing. */
export class FrameMeter {
  private frames: { at: number; drawMs: number }[] = [];
  private size = { width: 0, height: 0 };

  add(at: number, drawMs: number, width: number, height: number) {
    this.frames.push({ at, drawMs });
    this.size = { width, height };
    while (this.frames[0].at < at - WINDOW_MS) this.frames.shift();
  }

  /** Null when nothing was drawn lately. */
  read(now: number): FrameStats | null {
    const frames = this.frames.filter((f) => f.at >= now - WINDOW_MS);
    if (frames.length < 2) return null;
    const gaps = frames.slice(1).map((f, i) => f.at - frames[i].at);
    return {
      fps: Math.round((gaps.length * 1000) / (frames[frames.length - 1].at - frames[0].at)),
      drawMs: frames.reduce((sum, f) => sum + f.drawMs, 0) / frames.length,
      slowestMs: Math.max(...gaps),
      ...this.size,
    };
  }
}

/** One for each visualizer that's drawing. The page behind the Ambient player has its own, so the newest is the one on top. */
const meters: FrameMeter[] = [];

export function addFrameMeter(): { meter: FrameMeter; remove: () => void } {
  const meter = new FrameMeter();
  meters.push(meter);
  return { meter, remove: () => void meters.splice(meters.indexOf(meter), 1) };
}

export function readTopVisualizer(now: number): FrameStats | null {
  return meters.length > 0 ? meters[meters.length - 1].read(now) : null;
}
