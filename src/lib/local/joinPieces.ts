/** A sung word, or a whole line. In seconds of the song. */
export interface Piece {
  start: number;
  end: number;
}

/** A little more on both sides, because voices start before they're loud. */
const AROUND = 0.02;
const FADE_IN = 0.004;
const FADE_OUT = 0.015;
/** Words start with every half beat. One that ends this much of it too late is cut a little shorter. */
const STEPS_PER_BEAT = 2;
const OVER = 0.25;

/** Where each piece starts and how long it lasts, one after another or on the steps of a beat. All in seconds. */
export function layOut(pieces: Piece[], beat: number | null): { parts: { at: number; seconds: number }[]; length: number } {
  const parts: { at: number; seconds: number }[] = [];
  const step = beat && beat / STEPS_PER_BEAT;
  let end = 0;
  for (const piece of pieces) {
    const at = step ? Math.max(0, Math.ceil(end / step - OVER)) * step : end;
    const last = parts[parts.length - 1];
    if (last) last.seconds = Math.min(last.seconds, at - last.at);
    const seconds = Math.max(0.03, piece.end - piece.start);
    parts.push({ at, seconds });
    end = at + seconds;
  }
  // Going around stays on the beat too
  const length = beat ? Math.max(1, Math.ceil(end / beat - OVER / STEPS_PER_BEAT)) * beat : end;
  const last = parts[parts.length - 1];
  if (last) last.seconds = Math.min(last.seconds, length - last.at);
  return { parts, length };
}

/** Puts pieces of a song into one sound, each with soft edges. */
export function joinPieces(song: AudioBuffer, pieces: Piece[], { parts, length }: ReturnType<typeof layOut>, make: (length: number) => AudioBuffer): AudioBuffer {
  const { sampleRate } = song;
  const joined = make(Math.max(1, Math.round(length * sampleRate)));
  for (let c = 0; c < song.numberOfChannels; c++) {
    const from = song.getChannelData(c);
    const to = joined.getChannelData(c);
    parts.forEach(({ at, seconds }, i) => {
      const start = Math.round(pieces[i].start * sampleRate);
      const place = Math.round(at * sampleRate);
      const size = Math.round(seconds * sampleRate);
      for (let k = 0; k < size && place + k < to.length; k++) {
        const soft = Math.min(1, k / sampleRate / FADE_IN, (size - k) / sampleRate / FADE_OUT);
        to[place + k] += (from[start + k] ?? 0) * soft;
      }
    });
  }
  return joined;
}

/** Cuts pieces out of a song and puts them together, in a row or on the beat. `beat` is in seconds. */
export function makeSentence(song: AudioBuffer, wanted: Piece[], beat: number | null, make: (length: number) => AudioBuffer) {
  const pieces = wanted.map(({ start, end }) => ({ start: Math.max(0, start - AROUND), end: Math.min(song.duration, end + AROUND) }));
  const plan = layOut(pieces, beat);
  return { plan, joined: joinPieces(song, pieces, plan, make) };
}
