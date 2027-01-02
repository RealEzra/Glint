import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { ArrowRight, Infinity as Endless, Play, Plus, Square, Trash2, Volume2, VolumeX, X } from "lucide-react";
import { MapButton, Mapping, type MidiPlace } from "@/components/studio/MidiMapping";
import { useFrames } from "@/components/studio/Screen";
import { useDrawing } from "@/components/studio/useDrawing";
import { useSongPlays } from "@/components/studio/useSongPlays";
import { Slider } from "@/components/ui/slider";
import { DRUM_PADS } from "@/lib/effects/midi";
import { BEATS, emptyPattern, type Hit, isEmpty, type Machine, MACHINE_STEPS, MOST_TURNS, type Pattern, PATTERN_NAMES, sameHits } from "@/lib/studio/drumMachine";
import { type Drum, KIT } from "@/lib/studio/instrument";
import { useStudioStore } from "@/lib/studio/studioStore";
import { useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";

const STEPS = Array.from({ length: MACHINE_STEPS }, (_, i) => i);
const PLACES = DRUM_PADS.map((p): MidiPlace => [`press-${p.id}`, p.label]);
const SAYS = ["off", "on", "loud"];
const along = () => usePlayerStore.getState().along();
const now = () => useStudioStore.getState().keysDrums;
const change = (patch: Partial<Machine>) => useStudioStore.getState().change({ keysDrums: { ...now(), ...patch } });
const setPattern = (which: number, pattern: Pattern) => change({ patterns: now().patterns.map((p, i) => (i === which ? pattern : p)) });

/** Whether the drum machine runs. */
function useRuns(): boolean {
  const [runs, setRuns] = useState(false);
  useEffect(() => {
    const player = along();
    if (!player) return;
    player.onMachine = () => setRuns(player.machineRuns);
    setRuns(player.machineRuns);
    return () => void (player.onMachine = () => {});
  }, []);
  return runs;
}

/** Keeps the instrument's drum machine as it's drawn here, also while this is closed. */
export function useMachine() {
  const machine = useStudioStore((s) => s.keysDrums);
  useEffect(() => {
    const player = along();
    if (player) player.machine = machine;
  }, [machine]);
}

/** Draws beats, step by step. */
export function DrumMachine() {
  const machine = useStudioStore((s) => s.keysDrums);
  const { patterns, shown, order, swing, muted, levels, from } = machine;
  const pattern = patterns[shown];
  const plays = useSongPlays();
  const runs = useRuns();
  /** With little room, there's one drum at a time. */
  const [drum, setDrum] = useState<Drum>("kick");
  const root = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);

  const draw = (id: Drum, step: number, hit: Hit) => {
    const { patterns, shown } = now();
    if (patterns[shown][id][step] !== hit) setPattern(shown, { ...patterns[shown], [id]: patterns[shown][id].map((h, i) => (i === step ? hit : h)) });
  };
  const { begin, follow } = useDrawing<Hit>(grid, (el, hit) => draw(el.dataset.row as Drum, Number(el.dataset.step), hit));
  const next = (hit: Hit) => ((hit + 1) % 3) as Hit;
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, id: Drum, step: number) => {
    const by = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key];
    if (!by) return;
    e.preventDefault();
    e.stopPropagation();
    const row = KIT[(KIT.findIndex((d) => d.id === id) + by[0] + KIT.length) % KIT.length].id;
    setDrum(row);
    const to = (step + by[1] + MACHINE_STEPS) % MACHINE_STEPS;
    // The row may only be there after this
    requestAnimationFrame(() => grid.current?.querySelector<HTMLElement>(`[data-row="${row}"][data-step="${to}"]`)?.focus());
  };

  // The light runs along without drawing everything again
  const lit = useRef("");
  useFrames(grid, () => {
    const place = along()?.machinePlace ?? null;
    const at = place ? `${place.pattern === now().shown ? place.step : ""}/${place.turn}/${place.pattern}` : "";
    if (at !== lit.current) {
      lit.current = at;
      root.current!.querySelectorAll("[data-now]").forEach((el) => el.removeAttribute("data-now"));
      if (place) {
        if (place.pattern === now().shown) grid.current!.querySelectorAll(`[data-step="${place.step}"]`).forEach((el) => el.setAttribute("data-now", ""));
        root.current!.querySelectorAll(`[data-turn="${place.turn}"], [data-pattern="${place.pattern}"]`).forEach((el) => el.setAttribute("data-now", ""));
      }
    }
    return runs;
  });

  const put = (to: Pattern, text: string, more: Partial<Machine> = {}) => {
    const before = now();
    setPattern(shown, to);
    change(more);
    // What comes with Glint is quickly chosen again
    if (!isEmpty(pattern) && !BEATS.some((b) => sameHits(b.pattern, pattern))) useMessageStore.getState().show(text, { undo: () => change({ patterns: before.patterns, swing: before.swing }) });
  };
  const toLoop = () => {
    const loop = along()?.machineToLoop() ?? null;
    if (loop === null) useMessageStore.getState().showError("All four loops are in use. Empty one first.");
    else useMessageStore.getState().show(`The beat is loop ${loop + 1} now`);
  };
  const chosen = BEATS.find((b) => sameHits(b.pattern, pattern));

  return (
    <div ref={root} role="group" aria-label="Drum machine" className="studio-machine">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="studio-key studio-machine-play" aria-pressed={runs} onClick={() => (runs ? along()?.stopMachine() : along()?.startMachine())}>
          {runs ? <Square aria-hidden /> : <Play aria-hidden />} {runs ? "Stop" : "Play"}
        </button>
        <div role="group" aria-label="Pattern" className="flex gap-1.5">
          {PATTERN_NAMES.map((name, i) => (
            <button key={name} type="button" data-pattern={i} className="studio-key studio-machine-letter" aria-label={`Pattern ${name}${isEmpty(patterns[i]) ? ", empty" : ""}`} title="Shows this pattern" aria-pressed={i === shown} onClick={() => change({ shown: i })}>{name}</button>
          ))}
        </div>
        <label className="flex items-center gap-2">
          <span className="studio-engraved">Beat</span>
          <select
            className="studio-key studio-select"
            aria-label="Beats that come with Glint"
            value={chosen?.id ?? ""}
            onChange={(e) => {
              const beat = BEATS.find((b) => b.id === e.target.value);
              if (beat) put(beat.pattern, `Pattern ${PATTERN_NAMES[shown]} is now ${beat.label}`, { swing: beat.swing });
            }}
          >
            {!chosen && <option value="">{isEmpty(pattern) ? "Empty" : "Your own"}</option>}
            {BEATS.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <label className="studio-machine-swing">
          <span className="studio-engraved">Swing</span>
          <Slider min={0} max={100} value={[Math.round(swing * 100)]} aria-label="Swing" onValueChange={([v]) => change({ swing: v / 100 })} />
        </label>
        <MapButton part="drums" title="Let the pads on your controller play the drums. They work while Keys is open." />
      </div>
      <Mapping part="drums" places={PLACES} hint="Click a drum here, then press the pad on your controller that should play it." />

      <div role="group" aria-label="Drum" className="studio-machine-choice">
        {KIT.map(({ id, name }) => (
          <button
            key={id}
            type="button"
            className="studio-key"
            aria-pressed={id === drum}
            data-used={pattern[id].some((h) => h > 0) || undefined}
            onClick={() => {
              setDrum(id);
              along()?.sound?.hit(id, 0, levels[id]);
            }}
          >
            {name}
          </button>
        ))}
      </div>

      <div ref={grid} className="studio-machine-grid" onPointerMove={follow}>
        {KIT.map(({ id, name }) => {
          const off = muted.includes(id);
          return (
            <div key={id} role="group" aria-label={name} className="studio-machine-row" data-chosen={id === drum || undefined} data-off={off || undefined}>
              <button type="button" className="studio-machine-name" title="Press to hear it" onClick={() => along()?.sound?.hit(id, 0, levels[id])}>{name}</button>
              <div className="studio-machine-steps">
                {STEPS.map((i) => (
                  <button
                    key={i}
                    type="button"
                    data-row={id}
                    data-step={i}
                    data-beat={i % 4 === 0 || undefined}
                    data-hit={pattern[id][i] || undefined}
                    aria-label={`${name}, step ${i + 1}, ${SAYS[pattern[id][i]]}`}
                    tabIndex={i === 0 ? 0 : -1}
                    onPointerDown={(e) => begin(e, next(pattern[id][i]))}
                    onClick={(e) => e.detail === 0 && draw(id, i, next(pattern[id][i]))}
                    onKeyDown={(e) => onKeyDown(e, id, i)}
                  />
                ))}
              </div>
              <div className="studio-machine-level">
                <button type="button" aria-pressed={off} aria-label={`Mute ${name}`} title={off ? "Press to hear it again" : "Mute"} onClick={() => change({ muted: off ? muted.filter((m) => m !== id) : [...muted, id] })}>{off ? <VolumeX aria-hidden /> : <Volume2 aria-hidden />}</button>
                <Slider min={0} max={100} value={[Math.round(levels[id] * 100)]} aria-label={`Volume of ${name}`} onValueChange={([v]) => change({ levels: { ...now().levels, [id]: v / 100 } })} />
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="studio-engraved">Order</span>
        {order.map((which, i) => (
          <button key={i} type="button" data-turn={i} className="studio-key studio-machine-turn" aria-label={`Turn ${i + 1}: pattern ${PATTERN_NAMES[which]}. Press to remove`} title="Press to remove" onClick={() => change({ order: order.filter((_, n) => n !== i) })}>{PATTERN_NAMES[which]}<X aria-hidden /></button>
        ))}
        {order.length < MOST_TURNS && (
          <button type="button" className="studio-key" title="Patterns in the order take turns, one bar each. Without an order, the one you see repeats." onClick={() => change({ order: [...order, shown] })}><Plus aria-hidden /> Add {PATTERN_NAMES[shown]}</button>
        )}
        <div className="ml-auto flex flex-wrap gap-2">
          {plays && <button type="button" className="studio-key" title="Glint can't hear where a bar begins. Press until it fits." onClick={() => change({ from: (from + 1) % 4 })}><ArrowRight aria-hidden /> Move a beat</button>}
          <button type="button" className="studio-key" title="Puts this beat into an empty loop, so you can draw another one on top" disabled={(order.length > 0 ? order : [shown]).every((p) => isEmpty(patterns[p]))} onClick={toLoop}><Endless aria-hidden /> To a loop</button>
          <button type="button" className="studio-key" disabled={isEmpty(pattern)} onClick={() => put(emptyPattern(), `Pattern ${PATTERN_NAMES[shown]} is empty`)}><Trash2 aria-hidden /> Clear</button>
        </div>
      </div>
    </div>
  );
}
