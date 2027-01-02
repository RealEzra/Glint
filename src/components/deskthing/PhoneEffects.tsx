import { type KeyboardEvent, type PointerEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { AudioWaveform, ChevronsUp, LoaderCircle, Scissors } from "lucide-react";
import { PhoneDialog } from "@/components/deskthing/PhoneDialog";
import { Button } from "@/components/ui/button";
import { askPad, followHost, useHostRemote } from "@/lib/companion/hostRemote";
import { HandsSender } from "@/lib/companion/phonePad";
import type { PadAnswer } from "@/lib/companion/protocol";
import { filterText, snapFilter } from "@/lib/effects/controls";
import { PADS } from "@/lib/local/pads";
import { cn } from "@/lib/utils";

/** Room around the dot, in pixels. Keep in step with .phone-pad .fx-pad-way. */
const EDGE = 30;
const KEY_STEP = 8;
const KEYS: Record<string, [x: number, y: number]> = {
  ArrowLeft: [-KEY_STEP, 0], ArrowRight: [KEY_STEP, 0], ArrowUp: [0, KEY_STEP], ArrowDown: [0, -KEY_STEP],
};
const clamp = (value: number, min: number) => Math.round(Math.min(100, Math.max(min, value)));

/** A small tick in the hand, on phones that can. */
const tick = (ms = 8) => void navigator.vibrate?.(ms);

/** Web player: opens the effects pad, on devices that may use it. Everywhere else there's nothing. */
export function PhoneEffectsButton({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const may = useHostRemote((s) => s.effects);
  useEffect(followHost, []);
  const close = useCallback(() => setOpen(false), []);
  // The computer took the permission back
  useEffect(() => {
    if (!may) setOpen(false);
  }, [may]);
  if (!may) return null;
  return (
    <>
      <Button variant="ghost" size="icon-sm" aria-label="Effects" title="Effects" className={cn("shrink-0 rounded-full", className)} onClick={() => setOpen(true)}><AudioWaveform /></Button>
      {open && <PhoneEffects onClose={close} />}
    </>
  );
}

function PhoneEffects({ onClose }: { onClose: () => void }) {
  const [can, setCan] = useState<PadAnswer | null>(null);
  const [lost, setLost] = useState(false);
  const sender = useRef<HandsSender | null>(null);

  useEffect(() => {
    const mine = new HandsSender({
      send: (hands) => askPad({ type: "effects", hands }),
      onAnswer: (answer) => setCan((old) => (JSON.stringify(old) === JSON.stringify(answer) ? old : answer)),
      onLost: setLost,
      onNotAllowed: () => useHostRemote.setState({ effects: false }),
    });
    sender.current = mine;
    const letGo = () => mine.letGo();
    const onHide = () => document.hidden && mine.letGo();
    window.addEventListener("blur", letGo);
    window.addEventListener("pagehide", letGo);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("blur", letGo);
      window.removeEventListener("pagehide", letGo);
      document.removeEventListener("visibilitychange", onHide);
      mine.stop();
    };
  }, []);

  const cut = () => {
    setCan((old) => old && { ...old, cutting: true });
    askPad({ type: "cutPads" }).then((answer) => sender.current?.heard(answer), () => setCan((old) => old && { ...old, cutting: false }));
  };
  const works = can?.works === true && !lost;
  const problem = lost ? "Can't reach Glint on your computer." : can && !can.works ? "Effects work for songs that Glint plays itself. Start one from your library." : (can?.problem ?? "");

  return (
    <PhoneDialog label="Effects" title="Effects" fill onClose={onClose}>
      <div className="fx phone-pad-box">
        <div className="phone-pad" data-off={!works || undefined}>
          <TouchPad up={can?.up ?? "echo"} off={!works} onTouch={(touch) => sender.current?.touch(touch)} />
          <div className="phone-pad-keys">
            {problem && <p role="status" className="text-center text-sm text-pretty text-muted-foreground">{problem}</p>}
            <HoldKey className="phone-build" off={!works} ms={can?.buildMs ?? 4000} onHold={(on) => sender.current?.build(on)}>
              <span className="flex items-center gap-1.5"><ChevronsUp aria-hidden /> Build-up</span>
              <small>Hold, and let go for the drop</small>
            </HoldKey>
            <div role="group" aria-label="Pads" className="phone-pads">
              {Array.from({ length: PADS }, (_, pad) => {
                const on = can?.pads?.[pad];
                return (
                  <HoldKey
                    key={pad}
                    className="phone-key"
                    off={!works || !on}
                    label={on?.says ? `Pad ${pad + 1}: ${on.says}` : `Pad ${pad + 1}`}
                    onHold={(down) => (down ? sender.current?.press(pad) : sender.current?.lift(pad))}
                  >
                    {on && <Bars bars={on.bars} />}
                    {on?.says && <span aria-hidden className="phone-key-words">{on.says}</span>}
                  </HoldKey>
                );
              })}
              {works && !can.pads && <div className="phone-pads-empty"><CutButton first cutting={can.cutting} onCut={cut}>Cut what you just heard</CutButton></div>}
            </div>
            {works && can.pads && <CutButton cutting={can.cutting} onCut={cut}>Cut again</CutButton>}
            <p role="status" className="sr-only">{can?.cutting ? "Cutting the song" : can?.pads ? "The pads are ready" : ""}</p>
          </div>
        </div>
      </div>
    </PhoneDialog>
  );
}

function CutButton({ first, cutting, onCut, children }: { first?: boolean; cutting: boolean; onCut: () => void; children: ReactNode }) {
  return (
    <Button variant={first ? "default" : "secondary"} className="mx-auto h-11 shrink-0 rounded-full px-5" disabled={cutting} onClick={onCut}>
      {cutting ? <LoaderCircle aria-hidden className="animate-spin" /> : <Scissors aria-hidden />} {cutting ? "Cutting…" : children}
    </Button>
  );
}

const Bars = ({ bars }: { bars: string }) => (
  <svg aria-hidden viewBox={`0 0 ${bars.length} 20`} preserveAspectRatio="none">
    <path d={[...bars].map((peak, i) => `M${i + 0.5} ${10 - Math.max(0.4, Number(peak))}V${10 + Math.max(0.4, Number(peak))}`).join("")} />
  </svg>
);

interface HoldKeyProps {
  className: string;
  label?: string;
  off: boolean;
  /** How long it takes to fill up. */
  ms?: number;
  onHold: (on: boolean) => void;
  children: ReactNode;
}

/** Lights up under the finger right away, and not only once the computer answered. */
function HoldKey({ className, label, off, ms, onHold, children }: HoldKeyProps) {
  const [down, setDown] = useState(false);
  const held = useRef(false);
  const hold = (on: boolean) => {
    if (held.current === on) return;
    held.current = on;
    setDown(on);
    onHold(on);
    if (on) tick();
  };
  const letGo = () => hold(false);
  const letGoRef = useRef(letGo);
  letGoRef.current = letGo;
  useEffect(() => {
    if (off) letGoRef.current();
  }, [off]);
  const onKey = (e: KeyboardEvent, on: boolean) => {
    if (e.key !== " " && e.key !== "Enter") return;
    e.preventDefault();
    if (!e.repeat) hold(on);
  };
  return (
    <button
      type="button"
      className={className}
      aria-label={label}
      data-down={down || undefined}
      disabled={off}
      style={ms ? ({ "--build-ms": `${ms}ms` } as React.CSSProperties) : undefined}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        hold(true);
      }}
      onPointerUp={letGo}
      onPointerCancel={letGo}
      onLostPointerCapture={letGo}
      onKeyDown={(e) => onKey(e, true)}
      onKeyUp={(e) => onKey(e, false)}
      onBlur={letGo}
      onContextMenu={(e) => e.preventDefault()}
    >
      {children}
    </button>
  );
}

/** Two effects under one finger: sideways is the filter, up is echo or reverb. Everything is as before once it's gone. */
function TouchPad({ up, off, onTouch }: { up: PadAnswer["up"]; off: boolean; onTouch: (touch: { x: number; y: number } | null) => void }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const pad = useRef<HTMLDivElement>(null);
  const now = useRef(at);
  const pointer = useRef<number | null>(null);
  const keys = useRef(new Set<string>());

  const move = (x: number, y: number) => {
    const next = { x: clamp(x, -100), y: clamp(y, 0) };
    const middle = snapFilter(next.x / 100) === 0;
    if (now.current && middle && snapFilter(now.current.x / 100) !== 0) tick(5);
    now.current = next;
    setAt(next);
    onTouch(next);
  };
  const end = () => {
    pointer.current = null;
    keys.current.clear();
    if (!now.current) return;
    now.current = null;
    setAt(null);
    onTouch(null);
  };
  const endRef = useRef(end);
  endRef.current = end;
  useEffect(() => {
    if (off) endRef.current();
  }, [off]);
  useEffect(() => {
    const letGo = () => endRef.current();
    window.addEventListener("blur", letGo);
    return () => window.removeEventListener("blur", letGo);
  }, []);

  const follow = (e: PointerEvent) => {
    const box = pad.current!.getBoundingClientRect();
    const x = (e.clientX - box.left - EDGE) / (box.width - EDGE * 2);
    const y = (e.clientY - box.top - EDGE) / (box.height - EDGE * 2);
    move(x * 200 - 100, 100 - y * 100);
  };
  const filter = snapFilter((at?.x ?? 0) / 100);
  const name = up === "echo" ? "Echo" : "Reverb";
  return (
    <div
      ref={pad}
      role="slider"
      tabIndex={off ? -1 : 0}
      aria-roledescription="pad"
      aria-disabled={off}
      aria-label={`Filter and ${name.toLowerCase()}. Hold the arrow keys`}
      aria-valuemin={-100}
      aria-valuemax={100}
      aria-valuenow={Math.round(filter * 100)}
      aria-valuetext={`Filter: ${filterText(filter)}. ${name}: ${at?.y ?? 0}%`}
      className="fx-pad"
      data-touched={at !== null}
      onPointerDown={(e) => {
        if (off || e.button !== 0 || pointer.current !== null) return;
        pointer.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        tick();
        follow(e);
      }}
      onPointerMove={(e) => e.pointerId === pointer.current && follow(e)}
      onPointerUp={(e) => e.pointerId === pointer.current && end()}
      onPointerCancel={(e) => e.pointerId === pointer.current && end()}
      onLostPointerCapture={(e) => e.pointerId === pointer.current && end()}
      onKeyDown={(e) => {
        const step = KEYS[e.key];
        if (off || !step || e.ctrlKey || e.metaKey || e.altKey) return;
        e.preventDefault();
        keys.current.add(e.key);
        move((now.current?.x ?? 0) + step[0], (now.current?.y ?? 0) + step[1]);
      }}
      onKeyUp={(e) => keys.current.delete(e.key) && keys.current.size === 0 && end()}
      onBlur={end}
      onContextMenu={(e) => e.preventDefault()}
    >
      <span aria-hidden className="fx-pad-grid" />
      <span aria-hidden className="fx-pad-word fx-pad-up">{name}</span>
      <span aria-hidden className="fx-pad-word fx-pad-left">Less treble</span>
      <span aria-hidden className="fx-pad-word fx-pad-right">Less bass</span>
      <span aria-hidden className="fx-pad-way" style={{ transform: `translate(${(filter * 50).toFixed(1)}%, ${-(at?.y ?? 0)}%)` }}>
        <span className="fx-pad-dot" />
      </span>
    </div>
  );
}
