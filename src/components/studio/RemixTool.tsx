import { useEffect, useRef, useState } from "react";
import { LoaderCircle, Repeat, Rewind, Scissors, Timer } from "lucide-react";
import { KnockAnswer } from "@/components/party/KnockAnswer";
import { LunaAtPads } from "@/components/party/LunaAtPads";
import { RemixList } from "@/components/studio/RemixList";
import { useOfThisSong } from "@/components/studio/useOfThisSong";
import { PAD_BEATS, type PadBeats, type PadCut, PADS } from "@/lib/local/padBoard";
import { PAD_KEYS } from "@/lib/local/pads";
import { padWords } from "@/lib/lyrics/sentences";
import { knocked } from "@/lib/party/knock";
import { isCovered, isTyping } from "@/lib/playerKeys";
import { stopRemix } from "@/lib/studio/remixDeck";
import { useStudioStore } from "@/lib/studio/studioStore";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";
import { useSentenceStore } from "@/store/sentenceStore";

const BEATS: Record<PadBeats, string> = { 0.5: "½", 1: "1", 2: "2" };

const pads = () => usePlayerStore.getState().pads();
const press = (pad: number) => {
  const { padsRepeat, padsBackwards, padsOnBeat } = useStudioStore.getState();
  pads()?.press(pad, { repeat: padsRepeat, backwards: padsBackwards, onBeat: padsOnBeat });
  knocked("pads");
};
const release = (pad: number) => pads()?.release(pad);

export function RemixTool() {
  const { padBeats, padsRepeat, padsBackwards, padsOnBeat, change } = useStudioStore();
  const song = usePlayerStore((s) => s.track?.id);
  const sentences = useOfThisSong(useSentenceStore((s) => s.sentences));
  const covered = useAppStore((s) => s.ambientOpen);
  const [cut, setCut] = useState<PadCut | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [lit, setLit] = useState<number | null>(null);

  useEffect(() => {
    const board = pads();
    if (!board) return;
    board.onChange = setLit;
    // A remix brings its own pieces
    board.onCut = setCut;
    // A phone may have filled the pads already
    setCut(board.shown);
    board.inStudio = true;
    return () => {
      stopRemix(true);
      board.onChange = () => {};
      board.onCut = () => {};
      board.inStudio = false;
      if (!board.onPhone) board.forget();
      setCut(null);
      setLit(null);
      setProblem("");
    };
  }, [song]);

  const fill = async (beats: PadBeats, part?: { start: number }) => {
    setBusy(true);
    setProblem("");
    const { track } = usePlayerStore.getState();
    const made = await pads()?.cut(beats, part, padWords(sentences));
    setBusy(false);
    if (track?.id !== usePlayerStore.getState().track?.id) return;
    if (made === "too-long") setProblem("This song is too long for the pads. They take songs of up to 12 minutes.");
    else if (!made) setProblem("Glint couldn't cut this song. Try another one.");
  };
  const ready = cut !== null && !busy;
  usePadKeys(ready && !covered);

  return (
    <div className="flex h-full flex-col gap-3">
      <div role="group" aria-label="Pads" className="studio-pads">
        {Array.from({ length: PADS }, (_, i) => (
          <Pad key={i} pad={i} shape={cut?.shapes[i]} says={cut?.words?.find((w) => w.pad === i)?.text} lit={lit === i} backwards={padsBackwards} ready={ready} />
        ))}
        {cut && <KnockAnswer door="pads" />}
        {cut && <LunaAtPads busy={lit !== null || busy} />}
        {!cut && (
          <div className="studio-pads-empty">
            <button type="button" className="studio-key" disabled={busy} onClick={() => void fill(padBeats)}>
              {busy ? <LoaderCircle aria-hidden className="animate-spin" /> : <Scissors aria-hidden />} {busy ? "Cutting…" : "Cut what you just heard"}
            </button>
          </div>
        )}
      </div>
      <p role="status" className="sr-only">{busy ? "Cutting the song" : cut ? "The pads are ready" : ""}</p>
      {problem && <p role="alert" className="text-xs text-destructive">{problem}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {cut && (
          <button type="button" className="studio-key" title="Fills the pads with the part you just heard" disabled={busy} onClick={() => void fill(padBeats)}>
            {busy ? <LoaderCircle aria-hidden className="animate-spin" /> : <Scissors aria-hidden />} Cut again
          </button>
        )}
        <button type="button" className="studio-key" aria-pressed={padsRepeat} title="A pad goes around for as long as you hold it" onClick={() => change({ padsRepeat: !padsRepeat })}><Repeat aria-hidden /> Repeat</button>
        <button type="button" className="studio-key" aria-pressed={padsBackwards} title="Pads play backwards" onClick={() => change({ padsBackwards: !padsBackwards })}><Rewind aria-hidden /> Backwards</button>
        <button type="button" className="studio-key" aria-pressed={padsOnBeat} title="Pads wait a moment, so they always fit the beat" onClick={() => change({ padsOnBeat: !padsOnBeat })}><Timer aria-hidden /> On the beat</button>
        <div role="group" aria-label="Beats on each pad" className="studio-pad-beats">
          <span aria-hidden className="studio-engraved">Beats</span>
          {PAD_BEATS.map((beats) => (
            <button
              key={beats}
              type="button"
              className="studio-key"
              aria-label={beats === 0.5 ? "Half a beat" : beats === 1 ? "One beat" : "Two beats"}
              aria-pressed={padBeats === beats}
              disabled={busy}
              onClick={() => {
                change({ padBeats: beats });
                if (cut) void fill(beats, { start: cut.start });
              }}
            >
              {BEATS[beats]}
            </button>
          ))}
        </div>
      </div>
      <RemixList />
    </div>
  );
}

interface PadProps {
  pad: number;
  shape: number[] | undefined;
  /** The sentence that's on it. */
  says: string | undefined;
  lit: boolean;
  backwards: boolean;
  ready: boolean;
}

function Pad({ pad, shape, says, lit, backwards, ready }: PadProps) {
  const down = useRef(false);
  const letGo = () => {
    if (!down.current) return;
    down.current = false;
    release(pad);
  };
  const push = () => {
    if (down.current) return;
    down.current = true;
    press(pad);
  };
  return (
    <button
      type="button"
      className="studio-pad"
      data-lit={lit || undefined}
      disabled={!ready}
      aria-label={says ? `Pad ${pad + 1}: ${says}` : `Pad ${pad + 1}`}
      title={says}
      aria-keyshortcuts={PAD_KEYS[pad].toUpperCase()}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        push();
      }}
      onPointerUp={letGo}
      onPointerCancel={letGo}
      onLostPointerCapture={letGo}
      onBlur={letGo}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key !== " " && e.key !== "Enter") return;
        // Space would play or pause
        e.preventDefault();
        push();
      }}
      onKeyUp={(e) => (e.key === " " || e.key === "Enter") && letGo()}
    >
      {shape && (
        <svg aria-hidden viewBox={`0 0 ${shape.length} 20`} preserveAspectRatio="none" style={backwards ? { transform: "scaleX(-1)" } : undefined}>
          <path d={shape.map((peak, i) => `M${i + 0.5} ${10 - Math.max(0.4, peak * 9)}V${10 + Math.max(0.4, peak * 9)}`).join("")} />
        </svg>
      )}
      {says && <span aria-hidden className="studio-pad-words">{says}</span>}
      <kbd aria-hidden>{PAD_KEYS[pad].toUpperCase()}</kbd>
    </button>
  );
}

function usePadKeys(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const down = new Map<string, number>();
    const onDown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target) || isCovered()) return;
      const pad = PAD_KEYS.indexOf(e.key.toLowerCase());
      if (pad < 0) return;
      e.preventDefault();
      down.set(e.code, pad);
      press(pad);
    };
    const onUp = (e: KeyboardEvent) => {
      const pad = down.get(e.code);
      if (pad === undefined) return;
      down.delete(e.code);
      release(pad);
    };
    const releaseAll = () => {
      down.forEach((pad) => release(pad));
      down.clear();
    };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp, true);
    window.addEventListener("blur", releaseAll);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp, true);
      window.removeEventListener("blur", releaseAll);
      releaseAll();
    };
  }, [on]);
}
