/** Secret words and key sequences. */

export const SECRETS = {
  konami: ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "b", "a"],
  party: [..."party"],
  cat: [..."cat"],
  luna: [..."luna"],
  quinn: [..."quinn"],
  chunky: [..."chunky"],
  bunny: [..."bunny"],
  bunnies: [..."bunnies"],
  pet: [..."pet"],
} as const;

export type Secret = keyof typeof SECRETS;

/** After this many of its keys it's surely the code, and the rest of them shouldn't do anything else. */
const SURE_AFTER = 4;
/** A longer break starts over. */
const PAUSE_MS = 2000;
const LONGEST = Math.max(...Object.values(SECRETS).map((keys) => keys.length));

/** Remembers the last few keys and says when they finish a secret. */
export class SecretKeys {
  private keys: string[] = [];
  private lastAt = -Infinity;
  /** The last key belongs to the long code, whose arrows would move the song. */
  inCode = false;

  press(key: string, at: number): Secret | null {
    if (at - this.lastAt > PAUSE_MS) this.keys = [];
    this.lastAt = at;
    this.keys = [...this.keys, key.length === 1 ? key.toLowerCase() : key].slice(-LONGEST);
    const code = SECRETS.konami;
    this.inCode = code.some((_, i) => i >= SURE_AFTER && code.slice(0, i + 1).join() === this.keys.slice(-i - 1).join());
    for (const [name, keys] of Object.entries(SECRETS)) {
      const last = this.keys.slice(-keys.length);
      if (last.length < keys.length || keys.some((k, i) => k !== last[i])) continue;
      this.keys = [];
      return name as Secret;
    }
    return null;
  }
}

export const LOGO_TAPS = 7;
const TAP_GAP_MS = 700;

/** Counts quick taps in a row. */
export function countTap(state: { count: number; at: number }, now: number): { count: number; at: number } {
  const quick = now - state.at <= TAP_GAP_MS && state.count < LOGO_TAPS;
  return { count: quick ? state.count + 1 : 1, at: now };
}
