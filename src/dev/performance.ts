/** How well Glint runs. Frames are only counted while someone looks, since counting takes a little work itself. */
import type { Entry } from "@/lib/dev/record";
import { recorder } from "@/lib/dev/record";

const WINDOW_MS = 5000;
const NOBODY_LOOKS_MS = 4000;

let frames: number[] = [];
let askedAt = 0;
let running = false;

function count(now: number) {
  frames.push(now);
  while (frames[0] < now - WINDOW_MS) frames.shift();
  if (performance.now() - askedAt > NOBODY_LOOKS_MS) {
    running = false;
    frames = [];
    return;
  }
  requestAnimationFrame(count);
}

interface LongTask {
  at: number;
  ms: number;
}
/** Times that the page couldn't react, since this file was loaded. Only Chromium tells. */
const longTasks: LongTask[] = [];
try {
  new PerformanceObserver((list) => {
    for (const { startTime, duration } of list.getEntries()) longTasks.push({ at: performance.timeOrigin + startTime, ms: Math.round(duration) });
    longTasks.splice(0, longTasks.length - 200);
  }).observe({ type: "longtask", buffered: true });
} catch {
  // This web view can't
}

export interface SlowCall {
  name: string;
  area: string;
  times: number;
  averageMs: number;
  longestMs: number;
  failed: number;
}

/** The calls that took the longest together, so a quick one that's asked all the time counts too. */
export function slowCalls(entries: readonly Entry[], most = 15): SlowCall[] {
  const calls = new Map<string, SlowCall & { total: number }>();
  for (const { ms, text, area, level, times } of entries) {
    if (ms === undefined || (area !== "native" && area !== "network")) continue;
    // The same address with other words in it is the same call
    const name = text.replace(/\?.*$/, "");
    const call = calls.get(name) ?? { name, area, times: 0, averageMs: 0, longestMs: 0, failed: 0, total: 0 };
    calls.set(name, call);
    call.times += times;
    call.total += ms * times;
    call.longestMs = Math.max(call.longestMs, ms);
    call.averageMs = call.total / call.times;
    if (level === "error") call.failed++;
  }
  return [...calls.values()].sort((a, b) => b.total - a.total).slice(0, most).map(({ total: _, ...call }) => call);
}

export interface FrameRate {
  perSecond: number;
  /** The longest time between two frames. */
  longestMs: number;
  /** Frames that came so late that someone may see it. */
  late: number;
}

export function frameRate(times: readonly number[]): FrameRate | null {
  if (times.length < 10) return null;
  const gaps = times.slice(1).map((t, i) => t - times[i]);
  const usual = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)];
  return {
    perSecond: Math.round(((times.length - 1) * 1000) / (times[times.length - 1] - times[0])),
    longestMs: Math.round(Math.max(...gaps)),
    late: gaps.filter((gap) => gap > Math.max(34, usual * 1.8)).length,
  };
}

export interface Performance {
  frames: FrameRate | null;
  calls: SlowCall[];
  /** Null where the web view doesn't tell. */
  longTasks: LongTask[] | null;
  page: Record<string, string | number>;
}

const megabytes = (bytes: number) => `${(bytes / 1048576).toFixed(1)} MB`;

export function readPerformance(): Performance {
  askedAt = performance.now();
  if (!running) {
    running = true;
    requestAnimationFrame(count);
  }
  const { memory } = performance as unknown as { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } };
  const [load] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  return {
    frames: frameRate(frames),
    calls: slowCalls(recorder.entries),
    longTasks: PerformanceObserver.supportedEntryTypes?.includes("longtask") ? longTasks.slice(-10).reverse() : null,
    page: {
      ...(memory && { "memory of the page": `${megabytes(memory.usedJSHeapSize)} of ${megabytes(memory.jsHeapSizeLimit)}` }),
      "elements on the page": document.getElementsByTagName("*").length,
      canvases: document.getElementsByTagName("canvas").length,
      "running animations": document.getAnimations?.().length ?? 0,
      ...(load && { "page was there after": `${Math.round(load.domContentLoadedEventEnd)} ms` }),
      "open for": `${Math.round(performance.now() / 60_000)} minutes`,
      "log entries": recorder.entries.length,
    },
  };
}

/** For a snapshot, which may be taken without the tab open. Returns once there are frames to count. */
export async function measurePerformance(): Promise<Performance> {
  readPerformance();
  await new Promise((done) => setTimeout(done, 1200));
  return readPerformance();
}
