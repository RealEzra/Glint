/** BPM and key from ReccoBeats, which needs no key. It finds songs by their codes, and credits.fm knows those. */
import { type Ask, askService, cleanIsrc, type CreditedSong, findCopies } from "@/lib/credits/creditsFm";

export interface FoundBpm {
  bpm: number | null;
  key: string | null;
}

interface Features {
  isrc?: string;
  tempo?: number;
  /** From 0 for C to 11 for B. -1 when it couldn't tell. */
  key?: number;
  /** 1 is major, 0 is minor. */
  mode?: number;
}

const NOTES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];

export function readFeatures({ tempo, key, mode }: Features): FoundBpm {
  const note = NOTES[key ?? -1];
  return { bpm: tempo && tempo > 0 ? Math.round(tempo) : null, key: note && (mode === 0 || mode === 1) ? `${note} ${mode ? "major" : "minor"}` : null };
}

/** What most copies of the song say. The code from the file goes first. */
export function pickBpm(found: Features[], own?: string): FoundBpm | null {
  const answers = found.map((f) => ({ ...readFeatures(f), isrc: f.isrc })).filter((f) => f.bpm || f.key);
  const mine = answers.find((a) => own && a.isrc === own);
  const votes = (a: FoundBpm) => answers.filter((b) => b.bpm === a.bpm).length;
  const best = mine ?? [...answers].sort((a, b) => votes(b) - votes(a))[0];
  return best ? { bpm: best.bpm, key: best.key } : null;
}

export type ReadFeatures = (isrcs: string[]) => Promise<Features[]>;

export async function findBpm(song: CreditedSong, askCredits: Ask, readAll: ReadFeatures): Promise<FoundBpm | null> {
  const own = cleanIsrc(song.isrc);
  const known = own ? pickBpm(await readAll([own]), own) : null;
  if (known) return known;
  const copies = await findCopies(song, askCredits);
  // A live version isn't at the speed of the original
  return copies && !copies.otherVersion ? pickBpm(await readAll(copies.isrcs), own) : null;
}

export const reccoBeats = (signal?: AbortSignal): ReadFeatures => async (isrcs) => {
  const found = (await askService("ReccoBeats", `https://api.reccobeats.com/v1/audio-features?ids=${isrcs.join()}`, { signal })) as { content?: Features[] } | null;
  return Array.isArray(found?.content) ? found.content : [];
};
