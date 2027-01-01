/** Puts encoded pictures into an MP4 file. Browsers can encode video, but leave the file around it to the page. */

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
}

/** Ticks per picture. */
const TICKS = 512;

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

function moov(track: VideoTrack, dataAt: number): Uint8Array {
  const { width, height, fps, samples, description } = track;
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
    full("stsc", 0, u32(1, 1, samples.length, 1)),
    full("stsz", 0, u32(0, samples.length, ...samples.map((s) => s.data.length))),
    full("stco", 0, u32(1, dataAt)));
  const media = box("mdia",
    full("mdhd", 0, u32(0, 0, fps * TICKS, length), u16(0x55c4, 0)),
    full("hdlr", 0, u32(0), text("vide"), u32(0, 0, 0), text("Video\0")),
    box("minf", full("vmhd", 1, u16(0, 0, 0, 0)), box("dinf", full("dref", 0, u32(1), full("url ", 1))), table));
  return box("moov",
    full("mvhd", 0, u32(0, 0, fps * TICKS, length, 0x10000), u16(0x100, 0), u32(0, 0), MATRIX, new Uint8Array(24), u32(2)),
    box("trak",
      full("tkhd", 3, u32(0, 0, 1, 0, length, 0, 0), u16(0, 0, 0, 0), MATRIX, u32(width * 0x10000, height * 0x10000)),
      ...(reordered ? [box("edts", full("elst", 0, u32(1, length, wait, 0x10000)))] : []),
      media));
}

/** The whole file, with the description first, so it can start playing before all of it has arrived. */
export function writeMp4(track: VideoTrack): Uint8Array<ArrayBuffer> {
  const type = box("ftyp", text("isom"), u32(0x200), text("isomiso2avc1mp41"));
  const dataAt = type.length + moov(track, 0).length + 8;
  return join([type, moov(track, dataAt), box("mdat", ...track.samples.map((s) => s.data))]);
}
