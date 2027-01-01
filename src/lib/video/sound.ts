import { SOUND_TICKS, type SoundTrack } from "@/lib/video/mp4";

/** What videos sound like. AAC plays wherever H.264 does. */
export const SOUND_RATE = 48_000;
const CHANNELS = 2;
const BITRATE = 192_000;
const CONFIG: AudioEncoderConfig = { codec: "mp4a.40.2", sampleRate: SOUND_RATE, numberOfChannels: CHANNELS, bitrate: BITRATE };
/** The encoder gets this many samples at once. */
const STEP = SOUND_TICKS * 8;

/** AAC-LC with two channels at 48,000 samples a second, for encoders that don't describe what they made. */
const PLAIN_AAC = new Uint8Array([0x11, 0x90]);

/** Two channels of equal length. */
export type Stereo = [left: Float32Array<ArrayBuffer>, right: Float32Array<ArrayBuffer>];

/** Whether this browser can put sound into a video. */
export async function canEncodeSound(): Promise<boolean> {
  if (typeof AudioEncoder === "undefined" || typeof AudioData === "undefined") return false;
  return (await AudioEncoder.isConfigSupported(CONFIG).catch(() => null))?.supported ?? false;
}

/** The sound for `encodeVideo`. */
export async function encodeSound([left, right]: Stereo, signal: AbortSignal): Promise<SoundTrack> {
  const samples: Uint8Array[] = [];
  let description = PLAIN_AAC;
  let failed: Error | null = null;
  const encoder = new AudioEncoder({
    output: (chunk, metadata) => {
      const given = metadata?.decoderConfig?.description;
      if (given) {
        const bytes = ArrayBuffer.isView(given) ? new Uint8Array(given.buffer, given.byteOffset, given.byteLength).slice() : new Uint8Array(given).slice();
        // Some browsers give the whole box around it instead
        if (bytes.length >= 2 && bytes.length < 64 && bytes[0] >> 3 === 2) description = bytes as Uint8Array<ArrayBuffer>;
      }
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      samples.push(data);
    },
    error: (e) => (failed = e),
  });
  try {
    encoder.configure(CONFIG);
    for (let at = 0; at < left.length; at += STEP) {
      const length = Math.min(STEP, left.length - at);
      const planes = new Float32Array(length * CHANNELS);
      planes.set(left.subarray(at, at + length));
      planes.set(right.subarray(at, at + length), length);
      const data = new AudioData({ format: "f32-planar", sampleRate: SOUND_RATE, numberOfFrames: length, numberOfChannels: CHANNELS, timestamp: Math.round((at / SOUND_RATE) * 1e6), data: planes });
      encoder.encode(data);
      data.close();
    }
    await encoder.flush();
    if (failed) throw failed;
    signal.throwIfAborted();
    if (samples.length === 0) throw new Error("The sound came out empty.");
    return { rate: SOUND_RATE, channels: CHANNELS, bitrate: BITRATE, description, samples };
  } finally {
    if (encoder.state !== "closed") encoder.close();
  }
}
