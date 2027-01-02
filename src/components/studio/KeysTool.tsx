import { type CSSProperties, type PointerEvent, type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Grid3x3, Infinity as Endless, Keyboard, Magnet, Piano } from "lucide-react";
import { useSongPlays } from "@/components/studio/useSongPlays";
import { useKeysMidi } from "@/components/studio/useKeysMidi";
import { MidiCheck } from "@/components/studio/MidiCheck";
import { hasMidi, onMidiNote, useMidiStore } from "@/lib/effects/midiController";
import { isCovered, isTyping } from "@/lib/playerKeys";
import { KnockAnswer } from "@/components/party/KnockAnswer";
import { ArpeggioRow, useArpeggio } from "@/components/studio/ArpeggioRow";
import { KeysTempo } from "@/components/studio/KeysTempo";
import { DrumMachine, useMachine } from "@/components/studio/DrumMachine";
import { RecordRow } from "@/components/studio/RecordRow";
import { LoopsRow } from "@/components/studio/LoopsRow";
import { OwnSoundPanel } from "@/components/studio/OwnSoundPanel";
import { Slider } from "@/components/ui/slider";
import { useRecorder } from "@/lib/studio/recorder";
import { knocked } from "@/lib/party/knock";
import { type Drum, DRUMS, type Voice, VOICES } from "@/lib/studio/instrument";
import { fits, type MusicKey, nameKey, NOTES, playedNote, readKey, wrap12 } from "@/lib/studio/musicKey";
import { useStudioStore } from "@/lib/studio/studioStore";
import { MOST_TRANSPOSE, OCTAVES } from "@/lib/studio/tools";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

/** Two octaves and the next C. */
const SHOWN = 25;
/** The keys of a computer lie like a piano's: the middle row is white, and the one above is black. */
const LETTERS = [..."awsedftgyhujkolp;"];
const isBlack = (note: number) => [1, 3, 6, 8, 10].includes(note % 12);
const nameNote = (note: number) => `${NOTES[note % 12]}${Math.floor(note / 12) - 1}`;
const along = () => usePlayerStore.getState().along();

const ALL_KEYS: MusicKey[] = [false, true].flatMap((minor) => Array.from({ length: 12 }, (_, root) => ({ root, minor })));

export function KeysTool() {
  const { keysVoice, keysOwn, keysOctave, keysTranspose, keysLevel, keysFit, keysDrumsOpen, change } = useStudioStore();
  useMachine();
  const songId = usePlayerStore((s) => s.track?.id);
  const inFile = usePlayerStore((s) => (s.track ? s.localPlaying()?.key : undefined));
  const volume = usePlayerStore((s) => s.volumePercent);
  const [chosen, setChosen] = useState<{ song: string | undefined; key: MusicKey } | null>(null);
  const own = chosen?.song === songId && chosen ? chosen.key : null;
  const plays = useSongPlays();
  const [typing, setTyping] = useState(false);
  const [down, setDown] = useState<ReadonlySet<number>>(new Set());
  // What it is right now also depends on pitch, speed and what was heard
  const [, look] = useState(0);

  useEffect(() => {
    const player = along();
    if (!player) return;
    player.open();
    player.onChange = () => look((n) => n + 1);
    const timer = window.setInterval(() => look((n) => n + 1), 1000);
    return () => {
      window.clearInterval(timer);
      useRecorder.getState().cutOff();
      player.close();
    };
  }, []);
  // As loud as the song, or a little less
  useEffect(() => along()?.sound?.setVolume(keysLevel * (volume / 100) * 1.3), [keysLevel, volume]);
  useEffect(() => along()?.sound?.setOwn(keysOwn), [keysOwn]);
  useEffect(() => along()?.sound?.prepare(keysVoice), [keysVoice]);

  const fromFile = useMemo(() => readKey(inFile), [inFile]);
  // A key that someone picks is the one they hear, so nothing is moved
  const song = own ? { key: own, cents: 0, heard: false } : along()?.key(fromFile) ?? null;
  const key = song?.key ?? null;

  const now = useRef({ key, cents: 0, keysFit, keysVoice });
  now.current = { key, cents: song?.cents ?? 0, keysFit, keysVoice };
  /** Which note each finger, letter or MIDI key plays. */
  const playing = useRef(new Map<string, { shown: number; note: number }>());
  const piano = useRef<HTMLDivElement | null>(null);
  const arp = useArpeggio(now, piano);
  const { hold, end } = arp;
  const held = () => [...playing.current.values()].map((p) => p.note);
  const show = () => setDown(new Set([...playing.current.values()].map((p) => p.shown)));

  const press = useCallback((by: string, shown: number, strength = 0.8) => {
    const { key, cents, keysFit, keysVoice } = now.current;
    const before = playing.current.get(by);
    if (before?.shown === shown) return;
    const note = playedNote(shown, useStudioStore.getState().keysTranspose, keysFit ? key : null);
    playing.current.set(by, { shown, note });
    if (before && !held().includes(before.note)) along()?.stop(before.note);
    if (!hold(held(), strength)) along()?.play(note, keysVoice, cents, strength);
    show();
  }, [hold]);
  const release = useCallback((by: string) => {
    const before = playing.current.get(by);
    if (!before) return;
    playing.current.delete(by);
    if (!hold(held()) && !held().includes(before.note)) along()?.stop(before.note);
    show();
  }, [hold]);
  const midi = useRef<ReturnType<typeof useKeysMidi>>(null!);
  midi.current = useKeysMidi(release);
  const releaseAll = useCallback(() => {
    midi.current.forget();
    [...playing.current.keys()].forEach(release);
  }, [release]);

  useEffect(() => {
    window.addEventListener("blur", releaseAll);
    return () => {
      window.removeEventListener("blur", releaseAll);
      releaseAll();
    };
  }, [releaseAll]);
  useEffect(() => onMidiNote(({ note, strength }) => {
    const by = `midi${note}`;
    if (strength > 0) {
      midi.current.strikes(by);
      press(by, note, 0.25 + strength * 0.75);
    } else if (!midi.current.holds(by)) release(by);
  }), [press, release]);

  const first = (keysOctave + 1) * 12;
  const octave = OCTAVES.indexOf(keysOctave);
  const move = useCallback((by: number) => {
    const { keysOctave, change } = useStudioStore.getState();
    const next = OCTAVES[OCTAVES.indexOf(keysOctave) + by];
    if (!next) return;
    releaseAll();
    change({ keysOctave: next });
  }, [releaseAll]);
  const transpose = (to: number) => {
    if (Math.abs(to) > MOST_TRANSPOSE) return;
    releaseAll();
    change({ keysTranspose: to });
  };
  const moved = keysTranspose === 0 ? "0" : `${keysTranspose > 0 ? "+" : "−"}${Math.abs(keysTranspose)}`;
  useLetters(typing, first, press, release, releaseAll, move, () => setTyping(false));

  return (
    <div className="studio-keys flex h-full flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <label className="flex min-w-0 items-center gap-2 text-xs">
          <span className="studio-engraved">Key</span>
          <select
            className="studio-key studio-select"
            aria-label={plays ? "Key of the song" : "Key"}
            value={own ? nameKey(own) : ""}
            onChange={(e) => {
              const picked = ALL_KEYS.find((k) => nameKey(k) === e.target.value);
              setChosen(picked ? { song: songId, key: picked } : null);
            }}
          >
            <option value="">{key && !own ? nameKey(key) : plays ? "Automatic" : "No key"}</option>
            {ALL_KEYS.map((k) => <option key={nameKey(k)}>{nameKey(k)}</option>)}
          </select>
        </label>
        <p role="status" className="min-w-0 flex-1 text-xs text-muted-foreground">
          {own ? "You picked this key" : !song ? (plays ? "Listening for the key…" : "") : song.heard ? "Heard in the music" : "From the song's file"}
        </p>
        <div role="group" aria-label="Sound" className="flex flex-wrap gap-1.5">
          {VOICES.map(({ id, name }) => (
            <button key={id} type="button" className="studio-key" aria-pressed={keysVoice === id} onClick={() => change({ keysVoice: id as Voice })}>{name}</button>
          ))}
        </div>
      </div>

      {keysVoice === "own" && <OwnSoundPanel />}

      <PianoKeys piano={piano} first={first} transpose={keysTranspose} musicKey={key} down={down} letters={typing} onPress={press} onRelease={release} />

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="studio-key"
          aria-pressed={typing}
          title="Play with the letters on your computer. A is the first white key, W the first black one, and Z and X move by an octave."
          onClick={() => setTyping(!typing)}
        >
          <Keyboard aria-hidden /> Use my keyboard
        </button>
        {(plays || key) && <button type="button" className="studio-key" aria-pressed={keysFit} title={plays ? "Every key plays a note that fits the song" : "Every key plays a note that fits the chosen key"} onClick={() => change({ keysFit: !keysFit })}><Magnet aria-hidden /> Always fits</button>}
        <MidiButton />
        <div role="group" aria-label="Transpose" className="ml-auto flex items-center gap-1.5">
          <button type="button" className="studio-key studio-octave" aria-label="A half step lower" title="A half step lower" disabled={keysTranspose === -MOST_TRANSPOSE} onClick={() => transpose(keysTranspose - 1)}><ChevronLeft aria-hidden /></button>
          <button type="button" className="studio-engraved studio-transpose" title="Keys sound this many half steps higher or lower. Press for 0" aria-label={`Transpose: ${moved} half steps. Press for 0`} onClick={() => transpose(0)}>Transpose <span>{moved}</span></button>
          <button type="button" className="studio-key studio-octave" aria-label="A half step higher" title="A half step higher" disabled={keysTranspose === MOST_TRANSPOSE} onClick={() => transpose(keysTranspose + 1)}><ChevronRight aria-hidden /></button>
        </div>
        <div className="flex items-center gap-1.5">
          <button type="button" className="studio-key studio-octave" aria-label="Lower octave" title="Lower" disabled={octave === 0} onClick={() => move(-1)}><ChevronLeft aria-hidden /></button>
          <span className="studio-engraved" aria-live="polite">Octave {keysOctave}</span>
          <button type="button" className="studio-key studio-octave" aria-label="Higher octave" title="Higher" disabled={octave === OCTAVES.length - 1} onClick={() => move(1)}><ChevronRight aria-hidden /></button>
        </div>
      </div>
      <ArpeggioRow stays={arp.stays} onStays={arp.setStays} onEnd={end} />
      <div className="studio-drums-all">
        <Drums />
        {keysDrumsOpen && <DrumMachine />}
      </div>
      <LoopsRow />
      <KeysTempo />
      <RecordRow />
      <div className="flex items-center gap-3">
        <span aria-hidden className="studio-engraved">Volume</span>
        <Slider min={0} max={100} value={[Math.round(keysLevel * 100)]} aria-label="Volume of the instruments" onValueChange={([v]) => change({ keysLevel: v / 100 })} />
      </div>
    </div>
  );
}

interface PianoKeysProps {
  piano: RefObject<HTMLDivElement | null>;
  /** The first note, always a C. */
  first: number;
  transpose: number;
  musicKey: MusicKey | null;
  down: ReadonlySet<number>;
  letters: boolean;
  onPress: (by: string, note: number) => void;
  onRelease: (by: string) => void;
}

/** One finger can slide over the keys, and several can play at once. */
function PianoKeys({ piano, first, transpose, musicKey, down, letters, onPress, onRelease }: PianoKeysProps) {
  const notes = Array.from({ length: SHOWN }, (_, i) => first + i);
  const white = notes.filter((n) => !isBlack(n));
  const noteAt = (e: PointerEvent) => {
    const key = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-note]");
    return key && e.currentTarget.contains(key) ? Number(key.dataset.note) : null;
  };
  const follow = (e: PointerEvent) => {
    const note = noteAt(e);
    if (note === null) onRelease(`p${e.pointerId}`);
    else onPress(`p${e.pointerId}`, note);
  };
  const letGo = (e: PointerEvent) => onRelease(`p${e.pointerId}`);
  return (
    <div
      ref={piano}
      role="group"
      aria-label={musicKey ? `Piano. The lit keys fit ${nameKey(musicKey)}` : "Piano"}
      className="studio-piano"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        follow(e);
      }}
      onPointerMove={(e) => e.buttons & 1 && e.currentTarget.hasPointerCapture(e.pointerId) && follow(e)}
      onPointerUp={letGo}
      onPointerCancel={letGo}
      onLostPointerCapture={letGo}
      onContextMenu={(e) => e.preventDefault()}
    >
      {notes.map((note) => {
        const before = white.filter((w) => w < note).length;
        const black = isBlack(note);
        return (
          <button
            key={note}
            type="button"
            tabIndex={-1}
            data-note={note}
            data-black={black || undefined}
            data-down={down.has(note) || undefined}
            data-fits={(musicKey && fits(musicKey, note + transpose)) || undefined}
            data-home={(musicKey && wrap12(note + transpose) === musicKey.root) || undefined}
            aria-label={nameNote(note)}
            // For screen readers, which click without a pointer
            onClick={(e) => {
              if (e.detail !== 0) return;
              onPress("click", note);
              window.setTimeout(() => onRelease("click"), 400);
            }}
            data-second={note > first + 12 || undefined}
            style={{ "--at": before } as CSSProperties}
          >
            {letters && LETTERS[note - first] && <kbd aria-hidden>{LETTERS[note - first].toUpperCase()}</kbd>}
          </button>
        );
      })}
    </div>
  );
}

/** While it's on, letters belong to the piano, and not to the pads or the player's shortcuts. */
function useLetters(
  on: boolean, first: number, press: (by: string, note: number) => void, release: (by: string) => void, releaseAll: () => void, move: (by: number) => void, onEnd: () => void
) {
  const covered = useAppStore((s) => s.ambientOpen);
  const end = useRef(onEnd);
  end.current = onEnd;
  useEffect(() => {
    if (!on || covered) return;
    const onDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target) || isCovered()) return;
      const letter = e.key.toLowerCase();
      if (letter === "escape") return end.current();
      if (letter.length !== 1 || letter === " " || /\d/.test(letter)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      if (letter === "z" || letter === "x") return move(letter === "z" ? -1 : 1);
      const at = LETTERS.indexOf(letter);
      if (at >= 0) press(e.code, first + at);
    };
    const onUp = (e: KeyboardEvent) => release(e.code);
    window.addEventListener("keydown", onDown, true);
    window.addEventListener("keyup", onUp, true);
    return () => {
      window.removeEventListener("keydown", onDown, true);
      window.removeEventListener("keyup", onUp, true);
      releaseAll();
    };
  }, [on, covered, first, press, release, releaseAll, move]);
}

function MidiButton() {
  const { status, names, connect } = useMidiStore();
  const [checking, setChecking] = useState(false);
  if (!hasMidi()) return null;
  if (status === "on") {
    return (
      <>
        <button type="button" className="studio-key min-w-0" aria-label={`MIDI check: ${names[0] ?? "no controller"}`} title="Do keys sound late? Check it here" onClick={() => setChecking(true)}>
          <Piano aria-hidden /> <span className="truncate">{names[0] ?? "No controller"}</span>
        </button>
        {checking && <MidiCheck onClose={() => setChecking(false)} />}
      </>
    );
  }
  return (
    <button type="button" className="studio-key" title="Play on a keyboard that's plugged into your computer" disabled={status === "asking"} onClick={() => void connect()}>
      <Piano aria-hidden /> {status === "refused" ? "MIDI isn't allowed" : "Connect a MIDI keyboard"}
    </button>
  );
}

/** Hold one and it goes on in time with the song. */
function Drums() {
  const { drumsStay, keysDrumsOpen, change } = useStudioStore();
  const [going, setGoing] = useState<ReadonlySet<Drum>>(new Set());
  const row = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const player = along();
    if (!player) return;
    player.onHit = (drum) => {
      const light = row.current?.querySelector(`[data-drum="${drum}"] i`);
      light?.getAnimations().forEach((a) => a.cancel());
      light?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, easing: "ease-out" });
    };
  }, []);
  const set = (drum: Drum, on: boolean) => {
    if (on) along()?.startBeat(drum);
    else along()?.endBeat(drum);
    setGoing((all) => {
      const next = new Set(all);
      if (on) next.add(drum);
      else next.delete(drum);
      return next;
    });
  };
  const start = (drum: Drum) => {
    set(drum, !(drumsStay && going.has(drum)));
    knocked("drums");
  };
  const end = (drum: Drum) => !useStudioStore.getState().drumsStay && going.has(drum) && set(drum, false);

  return (
    <div ref={row} role="group" aria-label="Drums" className="studio-drums">
      {DRUMS.map(({ id, name }) => (
        <button
          key={id}
          type="button"
          data-drum={id}
          aria-pressed={going.has(id)}
          title={drumsStay ? "Press to start or stop" : "Hold to keep going"}
          className="studio-pad studio-drum"
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            start(id);
          }}
          onPointerUp={() => end(id)}
          onPointerCancel={() => end(id)}
          onLostPointerCapture={() => end(id)}
          onBlur={() => end(id)}
          onContextMenu={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            if (e.key !== " " && e.key !== "Enter") return;
            e.preventDefault();
            if (!e.repeat) start(id);
          }}
          onKeyUp={(e) => (e.key === " " || e.key === "Enter") && end(id)}
        >
          <i aria-hidden />
          <span>{name}</span>
        </button>
      ))}
      <button
        type="button"
        className="studio-key studio-drums-stay"
        aria-pressed={drumsStay}
        title="Drums go on until you press them again"
        onClick={() => {
          if (drumsStay) going.forEach((drum) => set(drum, false));
          change({ drumsStay: !drumsStay });
        }}
      >
        <Endless aria-hidden /> Keep going
      </button>
      <button type="button" className="studio-key studio-drums-stay" aria-pressed={keysDrumsOpen} aria-expanded={keysDrumsOpen} title="Draw a beat, step by step" onClick={() => change({ keysDrumsOpen: !keysDrumsOpen })}>
        <Grid3x3 aria-hidden /> Drum machine
      </button>
      <KnockAnswer door="drums" />
    </div>
  );
}
