import type { Hands, PadAnswer } from "@/lib/companion/protocol";
import { effectsWork } from "@/lib/effects/available";
import { snapFilter } from "@/lib/effects/controls";
import { useEffectPrefs } from "@/lib/effects/prefs";
import { BUILD_BEATS } from "@/lib/local/buildUp";
import type { Effects } from "@/lib/local/effects";
import type { PadBoard } from "@/lib/local/padBoard";
import { padWords } from "@/lib/lyrics/sentences";
import { useStudioStore } from "@/lib/studio/studioStore";
import { useEffectsStore } from "@/store/effectsStore";
import { usePlayerStore } from "@/store/playerStore";
import { useSentenceStore } from "@/store/sentenceStore";

/** A phone that holds something tells it a few times a second. After this long without news, it's let go. */
export const LET_GO_MS = 1000;
/** A phone with the page open looks every two seconds. After this long it has left, and the pads can go. */
export const LEFT_MS = 60_000;

interface Phone {
  hands: Hands;
  heardAt: number;
  /** When its finger came down, to know which phone was last. */
  touchedAt: number;
  /** A pad that goes around until the finger is gone. */
  pad: number | null;
}

const EMPTY: Hands = { touch: null, build: false, pad: null };
const phones = new Map<string, Phone>();
/** The last tap of each phone. Kept after it left, so an old message never plays a pad again. */
const taps = new Map<string, number>();
/** What was on before the first finger came down. */
let before: Partial<Effects> | null = null;
let building = false;
let looping = false;
let timer: ReturnType<typeof setTimeout> | undefined;
/** The pads that a phone uses. */
let board: PadBoard | null = null;
let cutting = false;
let problem = "";

const boardNow = () => usePlayerStore.getState().pads();

/** Does what all phones together hold now. */
function play() {
  const all = [...phones.values()];
  const { setEffects, press, release, effects } = useEffectsStore.getState();
  const finger = all.filter((p) => p.hands.touch).sort((a, b) => b.touchedAt - a.touchedAt)[0]?.hands.touch;
  if (finger) {
    const { padUp } = useEffectPrefs.getState();
    before ??= { filter: effects.filter, echo: effects.echo, reverb: effects.reverb };
    const next = { filter: snapFilter(finger.x / 100), [padUp]: finger.y === null ? before[padUp] : finger.y / 100 };
    if (next.filter !== effects.filter || next[padUp] !== effects[padUp]) setEffects(next);
  } else if (before) {
    const back = before;
    before = null;
    setEffects(back);
  }
  const build = all.some((p) => p.hands.build);
  if (build !== building) (build ? press : release)("build-up");
  building = build;
  const loop = all.some((p) => p.hands.loop);
  if (loop !== looping) (loop ? press : release)("loop");
  looping = loop;
}

function tap(from: string, phone: Phone, { pad, tap, down }: NonNullable<Hands["pad"]>) {
  const last = taps.get(from);
  if (last === undefined || tap > last) {
    taps.set(from, tap);
    liftPad(phone);
    const { padsRepeat, padsBackwards, padsOnBeat } = useStudioStore.getState();
    // The finger of a quick tap is gone already, so there's nothing to go around for
    const repeat = padsRepeat && down;
    boardNow()?.press(pad, { repeat, backwards: padsBackwards, onBeat: padsOnBeat });
    if (repeat) phone.pad = pad;
  } else if (tap === last && !down) liftPad(phone);
}

function liftPad(phone: Phone) {
  if (phone.pad !== null) boardNow()?.release(phone.pad);
  phone.pad = null;
}

/** Lets go of what phones hold that went quiet, and of the pads once they have all left. */
function look() {
  clearTimeout(timer);
  const now = Date.now();
  for (const [from, phone] of phones) {
    const quiet = now - phone.heardAt;
    if (quiet >= LET_GO_MS) {
      phone.hands = EMPTY;
      liftPad(phone);
    }
    if (quiet >= LEFT_MS) phones.delete(from);
  }
  play();
  // Another song plays, so its pads are of no use anymore
  if (board?.ready && !board.shown && !cutting) board.forget();
  if (phones.size === 0) return leavePads();
  const next = Math.min(...[...phones.values()].map((p) => p.heardAt + (holds(p.hands) || p.pad !== null ? LET_GO_MS : LEFT_MS)));
  timer = setTimeout(look, Math.max(20, next - now));
}

const holds = ({ touch, build, loop }: Hands) => touch !== null || build || loop === true;

/** The whole song is in memory for the pads, so it goes when nobody plays with them. */
function leavePads() {
  if (!board) return;
  board.onPhone = false;
  if (!board.inStudio) board.forget();
  board = null;
  problem = "";
}

/** A phone says what its fingers hold. The answer tells it what it can play with. */
export function phoneHands(from: string, hands: Hands): PadAnswer {
  if (!effectsWork()) {
    phones.delete(from);
    look();
    return answer();
  }
  const phone = phones.get(from) ?? { hands: EMPTY, heardAt: 0, touchedAt: 0, pad: null };
  // A loop goes back to what was heard, which Glint only knows from here on
  if (hands.loop !== undefined && !phones.has(from)) usePlayerStore.getState().openSoundRack();
  phones.set(from, phone);
  const now = Date.now();
  if (hands.touch && !phone.hands.touch) phone.touchedAt = now;
  phone.hands = hands;
  phone.heardAt = now;
  if (hands.pad) tap(from, phone, hands.pad);
  else liftPad(phone);
  look();
  return answer();
}

/** Puts what was just heard on the pads. It can take a few seconds, so phones hear later that it's done. */
export function cutForPhones(): PadAnswer {
  const now = boardNow();
  if (effectsWork() && now && !cutting) {
    board = now;
    board.onPhone = true;
    cutting = true;
    problem = "";
    const song = usePlayerStore.getState().localPlaying();
    const words = song ? useSentenceStore.getState().sentences.filter((s) => s.path === song.path) : [];
    void now.cut(useStudioStore.getState().padBeats, undefined, padWords(words)).catch(() => null).then((made) => {
      cutting = false;
      if (made === "too-long") problem = "This song is too long for the pads. They take songs of up to 12 minutes.";
      else if (!made && !now.shown) problem = "Glint couldn't cut this song. Try another one.";
    });
  }
  return answer();
}

function answer(): PadAnswer {
  const now = boardNow();
  const cut = now?.shown;
  return {
    works: effectsWork(),
    up: useEffectPrefs.getState().padUp,
    buildMs: Math.round((now?.beatMs ?? 500) * BUILD_BEATS),
    cutting,
    // One digit for each bar, because this goes to the phone many times a second
    pads: cut ? cut.shapes.map((bars, pad) => ({ bars: bars.map((b) => Math.round(b * 9)).join(""), says: cut.words?.find((w) => w.pad === pad)?.text ?? "" })) : null,
    problem,
  };
}
