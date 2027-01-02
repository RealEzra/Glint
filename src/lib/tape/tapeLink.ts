/**
 * A whole mixtape in a link. It's after the #, which browsers keep to themselves, so the website never gets it. The
 * website's page uses this file too.
 */
import { type Mixtape, readTapeFile, TAPE_COLORS, type TapeSong } from "@/lib/tape/mixtape";

const SITE = "https://glintmedia.app/tape#";
/** In front of the data, so links stay readable when they change. */
const FORMAT = "1";
/** Longer links get cut off in many apps. */
export const MAX_LINK = 8000;
/** Far more than any tape needs. A harmful link can unpack to gigabytes. */
const MAX_UNPACKED = 200_000;
const BROKEN = "This link isn't complete. Ask for it again, or for the mixtape as a file.";

/** Only names and lengths, as in the file. Nothing about where the music lies. */
const pack = (songs: readonly TapeSong[]) => songs.map(({ title, artist, album, durationMs, fromMs, toMs }) => {
  const song: unknown[] = [title, artist, album, durationMs, fromMs ?? 0, toMs ?? 0];
  while (song.length > 1 && !song[song.length - 1]) song.pop();
  return song;
});

/** Null when it's too long for a link. */
export async function tapeLink(tape: Mixtape): Promise<string | null> {
  const plain = JSON.stringify([tape.label, tape.note, TAPE_COLORS.findIndex((c) => c === tape.color), tape.minutes, pack(tape.sides[0]), pack(tape.sides[1])]);
  const packed = new Uint8Array(await new Response(new Blob([plain]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
  const link = `${SITE}${FORMAT}${btoa(Array.from(packed, (byte) => String.fromCharCode(byte)).join("")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
  return link.length > MAX_LINK ? null : link;
}

/** What's after the # in a link to a tape, or null when that can't be one. */
export function dataInTapeLink(link: string): string | null {
  const data = link.slice(link.indexOf("#") + 1);
  return link.includes("#") && data.length <= MAX_LINK && /^\d[\w-]+$/.test(data) ? data : null;
}

async function unpack(data: string): Promise<string> {
  const bytes = Uint8Array.from(atob(data.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "";
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    length += value.byteLength;
    if (length > MAX_UNPACKED) {
      void reader.cancel().catch(() => {});
      throw new Error(BROKEN);
    }
    text += decoder.decode(value, { stream: true });
  }
}

/** Reads a tape from the data of a link, or throws an error that can be shown as it is. */
export async function readTapeData(data: string, now: number, id: string): Promise<Mixtape> {
  if (data[0] !== FORMAT) throw new Error("This mixtape is from a newer version of Glint. Update Glint, then try again.");
  let tape: unknown;
  try {
    tape = JSON.parse(await unpack(data.slice(1)));
  } catch {
    throw new Error(BROKEN);
  }
  if (!Array.isArray(tape)) throw new Error(BROKEN);
  const [label, note, color, minutes, ...sides] = tape as unknown[];
  const songs = (side: unknown) => (Array.isArray(side) ? side : []).filter(Array.isArray).map(([title, artist, album, durationMs, fromMs, toMs]: unknown[]) => ({ title, artist, album, durationMs, fromMs, toMs }));
  // The same checks as for a file that someone sent
  return readTapeFile(JSON.stringify({ app: "glint", kind: "mixtape", format: 1, label, note, color: TAPE_COLORS[Number(color)], minutes, sides: [songs(sides[0]), songs(sides[1])] }), now, id);
}
