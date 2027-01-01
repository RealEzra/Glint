/** Listens through a whole song away from the page, so nothing stutters. */
import { songLoudness } from "@/lib/local/loudness";
import type { Measured } from "@/lib/local/measured";
import { studySong } from "@/lib/local/songStudy";

export interface SongSamples {
  id: number;
  sides: Float32Array<ArrayBuffer>[];
  rate: number;
}

self.onmessage = async ({ data: { id, sides, rate } }: MessageEvent<SongSamples>) => {
  const sound = { sampleRate: rate, length: sides[0].length, numberOfChannels: sides.length, getChannelData: (side: number) => sides[side] };
  const { bars, bpm } = await studySong(sound, {}, async () => {});
  const measured: Measured = { bpm, lufs: songLoudness(sides, rate), bars };
  self.postMessage({ id, measured });
};
