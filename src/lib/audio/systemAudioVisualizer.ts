import { create } from "zustand";

export interface AudioVisualizerFrame {
  bands: number[]; // 16 normalized bands (0..1)
  bass: number;    // 0..1
  energy: number;  // 0..1
}

type FrameListener = (frame: AudioVisualizerFrame) => void;

const listeners = new Set<FrameListener>();

export function subscribeAudioFrame(fn: FrameListener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

let audioCtx: AudioContext | null = null;
let analyser: AnalyserNode | null = null;
let mediaStream: MediaStream | null = null;
let rafId = 0;
let lastEmitAt = 0;

// 16 log-spaced bin ranges for fftSize=256 (128 frequency bins)
const BAND_RANGES: [number, number][] = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [4, 6],
  [6, 8],
  [8, 11],
  [11, 15],
  [15, 20],
  [20, 26],
  [26, 34],
  [34, 44],
  [44, 56],
  [56, 72],
  [72, 94],
  [94, 120],
];

interface AudioVisualizerStore {
  active: boolean;
  error: string | null;
  sensitivity: number; // 0.5 .. 2.0
  start: () => Promise<void>;
  stop: () => void;
  setSensitivity: (val: number) => void;
}

function cleanupAudio() {
  if (rafId) {
    window.cancelAnimationFrame(rafId);
    rafId = 0;
  }
  if (mediaStream) {
    for (const track of mediaStream.getTracks()) track.stop();
    mediaStream = null;
  }
  if (audioCtx) {
    audioCtx.close().catch(() => {});
    audioCtx = null;
  }
  analyser = null;
  const zeroFrame: AudioVisualizerFrame = {
    bands: new Array(16).fill(0),
    bass: 0,
    energy: 0,
  };
  for (const fn of listeners) fn(zeroFrame);
}

export const useAudioVisualizerStore = create<AudioVisualizerStore>((set, get) => ({
  active: false,
  error: null,
  sensitivity: 1.15,

  setSensitivity: (val) =>
    set({ sensitivity: Math.max(0.5, Math.min(2.2, val)) }),

  stop: () => {
    cleanupAudio();
    set({ active: false, error: null });
  },

  start: async () => {
    cleanupAudio();
    set({ error: null });

    if (!navigator.mediaDevices?.getDisplayMedia) {
      set({
        active: false,
        error: "Desktop audio loopback is not supported in this browser context.",
      });
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        } as MediaTrackConstraints,
      });

      // Immediately release video tracks — we only analyze live system audio in memory
      for (const vTrack of stream.getVideoTracks()) {
        vTrack.stop();
        stream.removeTrack(vTrack);
      }

      const audioTracks = stream.getAudioTracks();
      if (audioTracks.length === 0) {
        cleanupAudio();
        set({
          active: false,
          error:
            "No audio track was shared. Re-enable and check 'Share system audio' in the picker.",
        });
        return;
      }

      mediaStream = stream;
      audioTracks[0].onended = () => {
        cleanupAudio();
        set({ active: false });
      };

      const ctx = new AudioContext();
      const source = ctx.createMediaStreamSource(stream);
      const node = ctx.createAnalyser();
      node.fftSize = 256;
      node.smoothingTimeConstant = 0.78;
      source.connect(node);

      audioCtx = ctx;
      analyser = node;

      const freqData = new Uint8Array(node.frequencyBinCount);
      set({ active: true, error: null });

      const loop = (now: number) => {
        if (!analyser) return;
        rafId = window.requestAnimationFrame(loop);
        if (now - lastEmitAt < 30) return; // ~33fps
        lastEmitAt = now;

        analyser.getByteFrequencyData(freqData);
        const sens = get().sensitivity;

        const bands = BAND_RANGES.map(([start, end]) => {
          let sum = 0;
          let count = 0;
          for (let i = start; i < end && i < freqData.length; i++) {
            sum += freqData[i];
            count++;
          }
          const avg = count > 0 ? sum / count / 255 : 0;
          return Math.min(1, avg * sens);
        });

        const bass = Math.min(1, ((bands[0] + bands[1] + bands[2]) / 3) * 1.15);
        const energy = bands.reduce((a, b) => a + b, 0) / bands.length;

        const frame: AudioVisualizerFrame = { bands, bass, energy };
        for (const fn of listeners) fn(frame);
      };

      rafId = window.requestAnimationFrame(loop);
    } catch (err) {
      cleanupAudio();
      set({
        active: false,
        error:
          err instanceof Error && err.name === "NotAllowedError"
            ? "Audio loopback permission was cancelled."
            : err instanceof Error
            ? err.message
            : "Could not start system audio visualizer.",
      });
    }
  },
}));
