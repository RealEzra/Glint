import { type SoundTrack, type VideoSample, type VideoTrack, writeMp4 } from "@/lib/video/mp4";

/** H.264 plays everywhere. The better profile first. */
const CODECS = ["avc1.640028", "avc1.4d0028", "avc1.42e028"];
const KEY_EVERY_S = 2;
/** The encoder is slower than the drawing, so this many pictures may wait for it. */
const MAX_WAITING = 6;

export interface VideoSize {
  width: number;
  height: number;
  fps: number;
}

const configFor = (codec: string, { width, height, fps }: VideoSize): VideoEncoderConfig => ({
  codec, width, height, framerate: fps, bitrate: 8_000_000, latencyMode: "quality", avc: { format: "avc" },
});

/** The settings this browser can make an MP4 with, or null. Linux and pages without https can't. */
export async function videoConfig(size: VideoSize): Promise<VideoEncoderConfig | null> {
  if (typeof VideoEncoder === "undefined" || typeof VideoFrame === "undefined") return null;
  for (const codec of CODECS) {
    const config = configFor(codec, size);
    if ((await VideoEncoder.isConfigSupported(config).catch(() => null))?.supported) return config;
  }
  return null;
}

/** Draws each picture and makes an MP4 of them, faster than it plays. `onProgress` goes from 0 to 1. */
export async function encodeVideo(
  config: VideoEncoderConfig, size: VideoSize, seconds: number, draw: (atMs: number) => HTMLCanvasElement, signal: AbortSignal, onProgress: (part: number) => void,
  sound?: SoundTrack
): Promise<Blob> {
  const { width, height, fps } = size;
  const frames = Math.round(seconds * fps);
  const samples: VideoSample[] = [];
  let about: Pick<VideoTrack, "description" | "colors"> | null = null;
  let failed: Error | null = null;

  const encoder = new VideoEncoder({
    output: (chunk, metadata) => {
      const { description, colorSpace } = metadata?.decoderConfig ?? {};
      if (description) {
        const bytes = ArrayBuffer.isView(description) ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength) : new Uint8Array(description);
        about ??= { description: bytes.slice(), colors: { primaries: colorSpace?.primaries, transfer: colorSpace?.transfer, matrix: colorSpace?.matrix, fullRange: colorSpace?.fullRange } };
      }
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      samples.push({ data, key: chunk.type === "key", frame: Math.round((chunk.timestamp * fps) / 1e6) });
    },
    error: (e) => (failed = e),
  });
  try {
    encoder.configure(config);
    for (let i = 0; i < frames; i++) {
      const frame = new VideoFrame(draw((i / fps) * 1000), { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) });
      encoder.encode(frame, { keyFrame: i % (fps * KEY_EVERY_S) === 0 });
      frame.close();
      // Also lets the page show how far it is. Timers run in hidden windows too, unlike animation frames.
      do await new Promise((resolve) => setTimeout(resolve, 0));
      while (encoder.encodeQueueSize > MAX_WAITING && !failed && !signal.aborted);
      if (failed) throw failed;
      signal.throwIfAborted();
      onProgress((i + 1) / frames);
    }
    await encoder.flush();
    if (failed) throw failed;
    if (!about || samples.length !== frames) throw new Error("The video came out incomplete.");
    return new Blob([writeMp4({ width, height, fps, samples, sound, ...(about as Pick<VideoTrack, "description" | "colors">) })], { type: "video/mp4" });
  } finally {
    if (encoder.state !== "closed") encoder.close();
  }
}
