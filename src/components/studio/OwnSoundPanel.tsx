import { type KeyboardEvent, type PointerEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Save, SlidersHorizontal, Trash2, X } from "lucide-react";
import { useKeysMidiStore } from "@/components/studio/useKeysMidi";
import { Knob, type KnobLearn } from "@/components/studio/Knob";
import { KEYS_PADS, midiLabel, type MidiTarget, targetName } from "@/lib/effects/midi";
import { hasMidi, useMidiStore } from "@/lib/effects/midiController";
import {
  cutoffAt, cutoffPart, envelopePath, FILTERS, filterPath, isSameSound, keepSound, LIMITS, MAX_SOUND_NAME, MOST_KEPT, type OwnSound, rangeOf, SOUND_BEATS, type SoundBeats, soundName, SOUNDS, USUAL_SOUND, type Wave, WAVES
} from "@/lib/studio/ownSound";
import { useStudioStore } from "@/lib/studio/studioStore";
import { useMessageStore } from "@/store/messageStore";

const change = (patch: Partial<OwnSound>) => {
  const { keysOwn, change } = useStudioStore.getState();
  change({ keysOwn: { ...keysOwn, ...patch } });
};

const WAVE_PATHS: Record<Wave, string> = {
  sawtooth: "M1 11L9 2V11L17 2V11",
  square: "M1 11V2H9V11H17V2",
  triangle: "M1 11L5 2L13 11L17 6.5",
  sine: "M1 6.5C3 -1 7 -1 9 6.5S15 14 17 6.5",
};

const seconds = (s: number) => (s < 0.995 ? `${Math.round(s * 1000)} ms` : `${s.toFixed(1)} s`);
const percent = (v: number) => `${Math.round(v * 100)}%`;
const hertz = (v: number) => (v < 995 ? `${Math.round(v)} Hz` : `${(v / 1000).toFixed(1)} kHz`);

/** Everything about "Your sound". What's turned is heard right away, also in notes and loops that already play. */
export function OwnSoundPanel() {
  const sound = useStudioStore((s) => s.keysOwn);
  const away = useKeysMidiStore((s) => s.away);
  const learn = useLearn();
  const knob = (name: keyof typeof LIMITS, label: string, full: string, shown: string) => (
    <Knob label={label} name={full} value={sound[name]} shown={shown} {...rangeOf(name)} hardware={away[name]} learn={learn(`keys-${name}`)} usual={USUAL_SOUND[name]} onChange={(value) => change({ [name]: value })} />
  );
  return (
    <section aria-label="Your sound" className="studio-own">
      <Sounds sound={sound} />
      <Mapping />
      <div className="studio-own-parts">
        <Part name="Waves">
          <Waves label="First wave" value={sound.wave} onPick={(wave) => change({ wave })} />
          <Waves label="Second wave" value={sound.second} onPick={(second) => change({ second })} />
          <div role="group" aria-label="Octave of the second wave" className="flex flex-wrap gap-1.5">
            {([[-1, "Octave down"], [0, "Same"], [1, "Octave up"]] as const).map(([octave, name]) => (
              <button key={octave} type="button" className="studio-key" aria-pressed={sound.octave === octave} onClick={() => change({ octave })}>{name}</button>
            ))}
          </div>
          <div className="studio-own-knobs">
            {knob("blend", "Second", "How much of the second wave", percent(sound.blend))}
            {knob("apart", "Detune", "How far the waves are out of tune", `${Math.round(sound.apart)} ct`)}
            {knob("glide", "Glide", "Glide from note to note", sound.glide ? seconds(sound.glide) : "Off")}
            {knob("drive", "Drive", "Drive", percent(sound.drive))}
          </div>
        </Part>
        <Part name="Filter">
          <div role="group" aria-label="Kind of filter" className="flex flex-wrap gap-1.5">
            {FILTERS.map(({ id, name, title }) => <button key={id} type="button" title={title} className="studio-key" aria-pressed={sound.filter === id} onClick={() => change({ filter: id })}>{name}</button>)}
          </div>
          <FilterPad sound={sound} />
        </Part>
        <Part name="Shape">
          <svg aria-hidden viewBox="0 0 100 30" preserveAspectRatio="none" className="studio-own-shape"><path d={envelopePath(sound)} vectorEffect="non-scaling-stroke" /></svg>
          <div className="studio-own-knobs">
            {knob("attack", "Attack", "Attack", seconds(sound.attack))}
            {knob("decay", "Decay", "Decay", seconds(sound.decay))}
            {knob("sustain", "Sustain", "Sustain", percent(sound.sustain))}
            {knob("release", "Release", "Release", seconds(sound.release))}
          </div>
        </Part>
        <Part name="Movement">
          <div className="studio-own-knobs">
            {knob("sweep", "Sweep", "How far each note opens the filter", sound.sweep ? `${sound.sweep.toFixed(1)} oct` : "Off")}
            {knob("wobble", "Wobble", "Wobble of the filter", percent(sound.wobble))}
            {knob("echo", "Echo", "Echo", percent(sound.echo))}
            {knob("reverb", "Reverb", "Reverb", percent(sound.reverb))}
          </div>
          <Beats label="Wobble" value={sound.wobbleBeats} off={sound.wobble === 0} onPick={(wobbleBeats) => change({ wobbleBeats })} />
          <Beats label="Echo" value={sound.echoBeats} off={sound.echo === 0} onPick={(echoBeats) => change({ echoBeats })} />
        </Part>
      </div>
    </section>
  );
}

const Part = ({ name, children }: { name: string; children: ReactNode }) => (
  <div role="group" aria-label={name} className="studio-own-part">
    <span aria-hidden className="studio-engraved">{name}</span>
    {children}
  </div>
);

const Waves = ({ label, value, onPick }: { label: string; value: Wave; onPick: (wave: Wave) => void }) => (
  <div role="group" aria-label={label} className="studio-own-waves">
    {WAVES.map(({ id, name }) => (
      <button key={id} type="button" className="studio-key" aria-label={name} title={name} aria-pressed={value === id} onClick={() => onPick(id)}>
        <svg aria-hidden viewBox="0 0 18 13" className="studio-own-wave"><path d={WAVE_PATHS[id]} /></svg>
      </button>
    ))}
  </div>
);

const Beats = ({ label, value, off, onPick }: { label: string; value: SoundBeats; off: boolean; onPick: (beats: SoundBeats) => void }) => (
  <label className="flex items-center justify-between gap-2 text-xs" data-off={off || undefined}>
    <span className="text-muted-foreground">{label} in time</span>
    <select className="studio-key studio-select" aria-label={`Length of one ${label.toLowerCase()}`} value={value} onChange={(e) => onPick(Number(e.target.value) as SoundBeats)}>
      {SOUND_BEATS.map(({ beats, name }) => <option key={beats} value={beats}>{name}</option>)}
    </select>
  </label>
);

const KEYS: Record<string, [x: number, y: number]> = { ArrowLeft: [-0.03, 0], ArrowRight: [0.03, 0], ArrowUp: [0, 0.05], ArrowDown: [0, -0.05] };

/** Sideways is the cutoff, and up is the resonance. It shows what the filter lets through. */
function FilterPad({ sound }: { sound: OwnSound }) {
  const pad = useRef<HTMLDivElement>(null);
  const most = LIMITS.resonance[1];
  const at = { x: cutoffPart(sound.cutoff), y: sound.resonance / most };
  const move = (x: number, y: number) => change({ cutoff: cutoffAt(x), resonance: Math.round(Math.min(1, Math.max(0, y)) * most * 10) / 10 });
  const follow = (e: PointerEvent) => {
    const box = pad.current!.getBoundingClientRect();
    move((e.clientX - box.left) / box.width, 1 - (e.clientY - box.top) / box.height);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const by = KEYS[e.key];
    if (!by || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    // A held key can be quicker than the page
    const { cutoff, resonance } = useStudioStore.getState().keysOwn;
    move(cutoffPart(cutoff) + by[0], resonance / most + by[1]);
  };
  return (
    <div
      ref={pad}
      role="slider"
      tabIndex={0}
      aria-roledescription="pad"
      aria-label="Cutoff and resonance. Left and right change the cutoff, up and down the resonance"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(at.x * 100)}
      aria-valuetext={`Cutoff ${hertz(sound.cutoff)}, resonance ${percent(at.y)}`}
      className="studio-own-pad"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        follow(e);
      }}
      onPointerMove={(e) => e.buttons & 1 && e.currentTarget.hasPointerCapture(e.pointerId) && follow(e)}
      onDoubleClick={() => change({ cutoff: USUAL_SOUND.cutoff, resonance: USUAL_SOUND.resonance })}
      onKeyDown={onKeyDown}
    >
      <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none"><path d={`${filterPath(sound)}V101H0Z`} /><path d={filterPath(sound)} vectorEffect="non-scaling-stroke" /></svg>
      <i aria-hidden style={{ left: `${at.x * 100}%`, bottom: `${at.y * 100}%` }} />
      <span aria-hidden>Cutoff {hertz(sound.cutoff)}</span>
      <span aria-hidden>Resonance {percent(at.y)}</span>
    </div>
  );
}

/** What moves a control now, for the knob on the screen that stands for it. */
function useLearn() {
  const { learning, map, learn } = useMidiStore();
  const mapping = useKeysMidiStore((s) => s.mapping);
  return (target: MidiTarget): KnobLearn | undefined => {
    if (!mapping) return undefined;
    const source = map[target];
    const waiting = learning === target;
    return { waiting, shown: waiting ? "Move it" : source ? midiLabel(source) : "Not set", onPick: () => learn(waiting ? null : target) };
  };
}

/** Starts giving out the controls of a controller. */
function MapButton() {
  const { status, names, connect } = useMidiStore();
  const { mapping, setMapping } = useKeysMidiStore();
  if (!hasMidi() && status !== "on") return null;
  const press = async () => {
    if (mapping) return setMapping(false);
    if (status !== "on") await connect();
    if (useMidiStore.getState().status === "on") setMapping(true);
  };
  return (
    <button type="button" className="studio-key" aria-pressed={mapping} disabled={status === "asking"} title="Let the knobs and pads on your controller move these. They work while Keys is open with Your sound." onClick={() => void press()}>
      <SlidersHorizontal aria-hidden /> {mapping ? "Done" : status === "on" && names.length === 0 ? "Map MIDI (no controller)" : "Map MIDI"}
    </button>
  );
}

/** Everything that has no knob on the screen, and how to forget one. */
function Mapping() {
  const mapping = useKeysMidiStore((s) => s.mapping);
  const { learning, map, forget } = useMidiStore();
  const learn = useLearn();
  useEffect(() => {
    if (!mapping) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      if (useMidiStore.getState().learning) useMidiStore.getState().learn(null);
      else useKeysMidiStore.getState().setMapping(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [mapping]);
  if (!mapping) return null;
  const waits = learning && targetName(learning);
  const others: [MidiTarget, string][] = [["keys-cutoff", "Cutoff"], ["keys-resonance", "Resonance"], ["keys-volume", "Volume"], ...KEYS_PADS.map((p): [MidiTarget, string] => [`press-${p.id}`, p.label])];
  return (
    <div className="studio-own-map">
      <p role="status" className="text-xs">
        {waits ? `${learning.startsWith("press-") ? "Press a pad or key" : "Turn a knob or move a fader"} on your controller for ${waits}.` : "Click a knob here, then move the one on your controller that should turn it."}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {others.map(([target, label]) => {
          const { waiting, shown, onPick } = learn(target)!;
          return <button key={target} type="button" className="studio-key" aria-pressed={waiting} onClick={onPick}>{label}: {shown}</button>;
        })}
        {learning && map[learning] && <button type="button" className="studio-key" onClick={() => { forget(learning); useMidiStore.getState().learn(null); }}><X aria-hidden /> Forget {targetName(learning)}</button>}
      </div>
    </div>
  );
}

/** Sounds to start from, and the ones that someone kept. */
function Sounds({ sound }: { sound: OwnSound }) {
  const kept = useStudioStore((s) => s.keysKept);
  const [naming, setNaming] = useState<string | null>(null);
  const mine = kept.find((k) => isSameSound(k.sound, sound));
  const given = SOUNDS.find((s) => isSameSound(s.sound, sound));
  const value = mine ? `k${mine.name}` : given ? `g${given.name}` : "";
  const pick = (id: string) => {
    const found = (id[0] === "k" ? kept : SOUNDS).find((s) => s.name === id.slice(1));
    if (found) useStudioStore.getState().change({ keysOwn: { ...found.sound } });
  };
  const keep = () => {
    const before = useStudioStore.getState().keysKept;
    const next = keepSound(before, naming ?? "", sound);
    if (!next) {
      if (soundName(naming)) useMessageStore.getState().showError(`You can keep up to ${MOST_KEPT} sounds. Remove one first.`);
      return;
    }
    useStudioStore.getState().change({ keysKept: next });
    setNaming(null);
    useMessageStore.getState().show(`Saved “${next[0].name}”`, { undo: () => useStudioStore.getState().change({ keysKept: before }) });
  };
  const remove = () => {
    if (!mine) return;
    useStudioStore.getState().change({ keysKept: kept.filter((k) => k !== mine) });
    useMessageStore.getState().show(`Removed “${mine.name}”`, { undo: () => useStudioStore.getState().change({ keysKept: kept }) });
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <select className="studio-key studio-select" aria-label="Start from a sound" value={value} onChange={(e) => pick(e.target.value)}>
        {!value && <option value="">Changed</option>}
        {kept.length > 0 && <optgroup label="Yours">{kept.map(({ name }) => <option key={name} value={`k${name}`}>{name}</option>)}</optgroup>}
        <optgroup label="To start from">{SOUNDS.map(({ name }) => <option key={name} value={`g${name}`}>{name}</option>)}</optgroup>
      </select>
      {naming === null ? (
        <>
          <button type="button" className="studio-key" disabled={!!value} title="Keep this sound under a name" onClick={() => setNaming("")}><Save aria-hidden /> Save</button>
          {mine && <button type="button" className="studio-key" onClick={remove}><Trash2 aria-hidden /> Remove</button>}
          <MapButton />
        </>
      ) : (
        <form
          className="flex min-w-0 items-center gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            keep();
          }}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.stopPropagation();
            setNaming(null);
          }}
        >
          <input autoFocus className="studio-own-name" aria-label="Name of the sound" placeholder="Name" maxLength={MAX_SOUND_NAME} value={naming} onChange={(e) => setNaming(e.target.value)} />
          <button type="submit" className="studio-key" disabled={!soundName(naming)}>Save</button>
          <button type="button" className="studio-key" aria-label="Cancel" title="Cancel" onClick={() => setNaming(null)}><X aria-hidden /></button>
        </form>
      )}
    </div>
  );
}
