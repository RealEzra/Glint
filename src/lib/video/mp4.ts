/** Puts encoded pictures and sound into an MP4 file. Browsers can encode video, but leave the file around it to the page. */

export interface VideoSample {
  data: Uint8Array;
  key: boolean;
  /** Which picture this is. An encoder may send them in another order than they're shown in. */
  frame: number;
}

export interface VideoTrack {
  width: number;
  height: number;
  fps: number;
  /** What a player needs to know to decode it: the contents of the avcC box. */
  description: Uint8Array;
  colors?: { primaries?: string | null; transfer?: string | null; matrix?: string | null; fullRange?: boolean | null };
  samples: readonly VideoSample[];
  sound?: SoundTrack;
}

export interface SoundTrack {
  rate: number;
  channels: number;
  bitrate: number;
  /** What a player needs to know to decode it: an AudioSpecificConfig. */
  description: Uint8Array;
  /** AAC, where each one holds `SOUND_TICKS` samples. */
  samples: readonly Uint8Array[];
}

/** Ticks per picture. */
const TICKS = 512;
/** Samples in one piece of AAC. */
export const SOUND_TICKS = 1024;

const u8 = (...values: number[]) => new Uint8Array(values);
const u16 = (...values: number[]) => new Uint8Array(values.flatMap((v) => [(v >> 8) & 255, v & 255]));
const u32 = (...values: number[]) => new Uint8Array(values.flatMap((v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]));
const text = (value: string) => new TextEncoder().encode(value);

function join(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const all = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

const box = (name: string, ...parts: Uint8Array[]) => join([u32(8 + parts.reduce((sum, p) => sum + p.length, 0)), text(name), ...parts]);
/** A box that starts with a version and flags. */
const full = (name: string, flags: number, ...parts: Uint8Array[]) => box(name, u32(flags), ...parts);

const MATRIX = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);

const PRIMARIES: Record<string, number> = { bt709: 1, bt470bg: 5, smpte170m: 6, bt2020: 9, smpte432: 12 };
const TRANSFERS: Record<string, number> = { bt709: 1, smpte170m: 6, linear: 8, "iec61966-2-1": 13, pq: 16, hlg: 18 };
const MATRICES: Record<string, number> = { rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6, "bt2020-ncl": 9 };

/** Without this, players guess the colors from the size of the picture, and can guess wrong. */
function colorBox({ colors }: VideoTrack): Uint8Array[] {
  const [primaries, transfer, matrix] = [PRIMARIES[colors?.primaries ?? ""], TRANSFERS[colors?.transfer ?? ""], MATRICES[colors?.matrix ?? ""]];
  if (primaries === undefined || transfer === undefined || matrix === undefined) return [];
  return [box("colr", text("nclx"), u16(primaries, transfer, matrix), u8(colors?.fullRange ? 128 : 0))];
}

/** Samples that are next to each other in the file. */
interface Chunk {
  sound: boolean;
  from: number;
  to: number;
  size: number;
}

/** Pictures and sound take turns each second, so a player never has to look far ahead. Without sound it's all one piece. */
function layOut({ samples, fps, sound }: VideoTrack): Chunk[] {
  const size = (all: readonly Uint8Array[]) => all.reduce((sum, d) => sum + d.length, 0);
  const pictures = samples.map((s) => s.data);
  if (!sound) return [{ sound: false, from: 0, to: samples.length, size: size(pictures) }];
  const perSecond = sound.rate / SOUND_TICKS;
  const chunks: Chunk[] = [];
  for (let second = 0; second * fps < pictures.length || second * perSecond < sound.samples.length; second++) {
    const add = (isSound: boolean, all: readonly Uint8Array[], each: number) => {
      const from = Math.min(all.length, Math.round(second * each));
      const to = Math.min(all.length, Math.round((second + 1) * each));
      if (to > from) chunks.push({ sound: isSound, from, to, size: size(all.slice(from, to)) });
    };
    add(false, pictures, fps);
    add(true, sound.samples, perSecond);
  }
  return chunks;
}

/** The boxes that say how many samples each chunk has, and where it is. */
function chunkBoxes(chunks: readonly Chunk[], dataAt: number, sound: boolean): Uint8Array[] {
  let at = dataAt;
  const places: number[] = [];
  const counts: number[] = [];
  for (const chunk of chunks) {
    if (chunk.sound === sound) {
      places.push(at);
      counts.push(chunk.to - chunk.from);
    }
    at += chunk.size;
  }
  const runs = counts.flatMap((n, i) => (n === counts[i - 1] ? [] : [i + 1, n, 1]));
  return [full("stsc", 0, u32(runs.length / 3, ...runs)), full("stco", 0, u32(places.length, ...places))];
}

/** One part of the description that AAC has from its MPEG-4 days. */
const part = (tag: number, ...parts: Uint8Array[]) => {
  const inside = join(parts);
  return join([u8(tag, inside.length), inside]);
};

const SOURCE = () => box("dinf", full("dref", 0, u32(1), full("url ", 1)));

function soundTrak(sound: SoundTrack, chunks: readonly Chunk[], dataAt: number, length: number): Uint8Array {
  const { rate, channels, bitrate, description, samples } = sound;
  const [places, at] = chunkBoxes(chunks, dataAt, true);
  const esds = full("esds", 0, part(3, u16(0), u8(0), part(4, u8(0x40, 0x15, 0, 0x18, 0), u32(bitrate, bitrate), part(5, description)), part(6, u8(2))));
  const mp4a = box("mp4a", u8(0, 0, 0, 0, 0, 0), u16(1), u32(0, 0), u16(channels, 16, 0, 0), u32(rate * 0x10000), esds);
  const table = box("stbl",
    full("stsd", 0, u32(1), mp4a),
    full("stts", 0, u32(1, samples.length, SOUND_TICKS)),
    places,
    full("stsz", 0, u32(0, samples.length, ...samples.map((s) => s.length))),
    at);
  return box("trak",
    full("tkhd", 3, u32(0, 0, 2, 0, length, 0, 0), u16(0, 0, 0x100, 0), MATRIX, u32(0, 0)),
    box("mdia",
      full("mdhd", 0, u32(0, 0, rate, samples.length * SOUND_TICKS), u16(0x55c4, 0)),
      full("hdlr", 0, u32(0), text("soun"), u32(0, 0, 0), text("Sound\0")),
      box("minf", full("smhd", 0, u16(0, 0)), SOURCE(), table)));
}

function moov(track: VideoTrack, chunks: readonly Chunk[], dataAt: number): Uint8Array {
  const { width, height, fps, samples, description, sound } = track;
  const [places, at] = chunkBoxes(chunks, dataAt, false);
  const length = samples.length * TICKS;
  // A picture can't be shown before it's decoded, so when they're out of order all of them wait a little
  const wait = Math.max(0, ...samples.map((s, i) => i - s.frame)) * TICKS;
  const reordered = samples.some((s, i) => s.frame !== i);

  const picture = box("avc1",
    u8(0, 0, 0, 0, 0, 0), u16(1), u32(0, 0, 0, 0), u16(width, height), u32(0x480000, 0x480000, 0), u16(1), new Uint8Array(32), u16(24, 0xffff),
    box("avcC", description), ...colorBox(track));
  const keys = samples.flatMap((s, i) => (s.key ? [i + 1] : []));
  const table = box("stbl",
    full("stsd", 0, u32(1), picture),
    full("stts", 0, u32(1, samples.length, TICKS)),
    ...(reordered ? [full("ctts", 0, u32(samples.length, ...samples.flatMap((s, i) => [1, (s.frame - i) * TICKS + wait])))] : []),
    full("stss", 0, u32(keys.length, ...keys)),
    places,
    full("stsz", 0, u32(0, samples.length, ...samples.map((s) => s.data.length))),
    at);
  const media = box("mdia",
    full("mdhd", 0, u32(0, 0, fps * TICKS, length), u16(0x55c4, 0)),
    full("hdlr", 0, u32(0), text("vide"), u32(0, 0, 0), text("Video\0")),
    box("minf", full("vmhd", 1, u16(0, 0, 0, 0)), SOURCE(), table));
  // The longest track says how long the whole file is
  const soundLength = sound ? Math.round((sound.samples.length * SOUND_TICKS * fps * TICKS) / sound.rate) : 0;
  return box("moov",
    full("mvhd", 0, u32(0, 0, fps * TICKS, Math.max(length, soundLength), 0x10000), u16(0x100, 0), u32(0, 0), MATRIX, new Uint8Array(24), u32(sound ? 3 : 2)),
    box("trak",
      full("tkhd", 3, u32(0, 0, 1, 0, length, 0, 0), u16(0, 0, 0, 0), MATRIX, u32(width * 0x10000, height * 0x10000)),
      ...(reordered ? [box("edts", full("elst", 0, u32(1, length, wait, 0x10000)))] : []),
      media),
    ...(sound ? [soundTrak(sound, chunks, dataAt, soundLength)] : []));
}

/** The whole file, with the description first, so it can start playing before all of it has arrived. */
export function writeMp4(track: VideoTrack): Uint8Array<ArrayBuffer> {
  const type = box("ftyp", text("isom"), u32(0x200), text("isomiso2avc1mp41"));
  const chunks = layOut(track);
  const dataAt = type.length + moov(track, chunks, 0).length + 8;
  const data = chunks.flatMap(({ sound, from, to }) => (sound ? track.sound!.samples.slice(from, to) : track.samples.slice(from, to).map((s) => s.data)));
  return join([type, moov(track, chunks, dataAt), box("mdat", ...data)]);
}
