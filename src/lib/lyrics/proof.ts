/** Before LRCLIB takes lyrics, it asks for a number that takes a while to find. That keeps spam out. */
export interface Puzzle {
  prefix: string;
  /** The hash of the prefix with the number behind it may not be higher than this. 64 hex digits. */
  target: string;
}

const K = new Int32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74,
  0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d,
  0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e,
  0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5,
  0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
const START = new Int32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);

/** The SHA-256 of one block. The first 16 words of `w` are what's hashed. */
function hashBlock(w: Int32Array, out: Int32Array) {
  for (let i = 16; i < 64; i++) {
    const x = w[i - 15];
    const y = w[i - 2];
    const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
    const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
    w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
  }
  let [a, b, c, d, e, f, g, h] = [START[0], START[1], START[2], START[3], START[4], START[5], START[6], START[7]];
  for (let i = 0; i < 64; i++) {
    const s1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
    const t1 = (h + s1 + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
    const s0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
    const t2 = (s0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
    h = g;
    g = f;
    f = e;
    e = (d + t1) | 0;
    d = c;
    c = b;
    b = a;
    a = (t1 + t2) | 0;
  }
  out[0] = a + START[0];
  out[1] = b + START[1];
  out[2] = c + START[2];
  out[3] = d + START[3];
  out[4] = e + START[4];
  out[5] = f + START[5];
  out[6] = g + START[6];
  out[7] = h + START[7];
}

/** One block has room for this much text. */
const ROOM = 55;
const DIGITS = 10;

/** Tries numbers with ten digits, beginning at `from`, until one fits. Null when none of the first `tries` does. */
export function solvePuzzle({ prefix, target }: Puzzle, from = 1e9, tries = 8e9): string | null {
  if (!/^[\x21-\x7e]+$/.test(prefix) || prefix.length + DIGITS > ROOM || !/^[\da-f]{64}$/i.test(target)) throw new Error("LRCLIB sent a puzzle that Glint doesn't know.");
  const most = Array.from({ length: 8 }, (_, i) => parseInt(target.slice(i * 8, i * 8 + 8), 16));
  const w = new Int32Array(64);
  const put = (at: number, code: number) => {
    const shift = 24 - (at % 4) * 8;
    w[at >> 2] = (w[at >> 2] & ~(0xff << shift)) | (code << shift);
  };
  const digits = Array.from(String(from), Number);
  const length = prefix.length + digits.length;
  for (let i = 0; i < prefix.length; i++) put(i, prefix.charCodeAt(i));
  digits.forEach((digit, i) => put(prefix.length + i, 48 + digit));
  put(length, 0x80);
  w[15] = length * 8;

  const out = new Int32Array(8);
  for (let n = 0; n < tries; n++) {
    hashBlock(w, out);
    for (let i = 0; ; i++) {
      const part = out[i] >>> 0;
      if (i === 8 || part < most[i]) return digits.join("");
      if (part > most[i]) break;
    }
    // Counts on in place, which is much faster than writing the number again
    let i = digits.length - 1;
    while (i >= 0 && digits[i] === 9) put(prefix.length + i, 48 + (digits[i--] = 0));
    if (i < 0) return null;
    put(prefix.length + i, 48 + ++digits[i]);
  }
  return null;
}
