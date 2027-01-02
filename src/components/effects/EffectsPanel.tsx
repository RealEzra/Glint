import { useEffect, useRef, useState } from "react";
import { Mic2, RotateCcw, SlidersVertical, X } from "lucide-react";
import { CutButtons } from "@/components/effects/CutButtons";
import { EffectsPad } from "@/components/effects/EffectsPad";
import { FilterKnob } from "@/components/effects/FilterKnob";
import { HoldButtons } from "@/components/effects/HoldButtons";
import { LookAhead } from "@/components/effects/LookAhead";
import { MidiOptions } from "@/components/effects/MidiOptions";
import { Pitch, Speed } from "@/components/effects/Practice";
import { QuieterVocals } from "@/components/effects/Vocals";
import { WalkButton, WalkHeader, WalkMap } from "@/components/effects/WalkMap";
import { PlayerPanel } from "@/components/player/PlayerPanel";
import { InPanel, Segmented, SliderRow } from "@/components/settings/controls";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { filterText } from "@/lib/effects/controls";
import { hasMidi } from "@/lib/effects/midiController";
import { useEffectPrefs } from "@/lib/effects/prefs";
import { anyEffect, type Effects, MOODS, NO_EFFECTS } from "@/lib/local/effects";
import { useAppStore } from "@/store/appStore";
import { useEffectsStore } from "@/store/effectsStore";
import { djName, effectsLocked, useJamStore } from "@/store/jamStore";

interface EffectsPanelProps {
  open: boolean;
  onClose: () => void;
  placement?: "bottom-right" | "top-right";
}

/** Only render this while the effects can be heard, see `useEffectsWork`. */
export function EffectsPanel({ open, onClose, placement }: EffectsPanelProps) {
  // It closes when the effects stop working, and shouldn't be open once they're back
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => () => close.current(), []);

  const [walking, setWalking] = useState(false);
  const locked = useJamStore(effectsLocked);

  return (
    <PlayerPanel label="Effects" open={open} onClose={onClose} placement={placement}>
      <InPanel.Provider value={true}>
        {walking && <div className="fx"><WalkHeader onBack={() => setWalking(false)} onClose={onClose} /><WalkMap /></div>}
        <div className="fx" hidden={walking}>
          <Header onClose={onClose} />
          <div className="fx-body">
            <WhoseEffects />
            <div className={lockedClass(locked)} inert={locked}>
              <div className="fx-deck">
                <Filter />
                <Pad />
              </div>
              <LookAhead visible={open && !walking} />
              <section aria-labelledby="fx-hold-title">
                <h3 id="fx-hold-title" className="fx-heading">Hold <span>or keep 1 to 7 pressed</span></h3>
                <HoldButtons visible={open} />
              </section>
              <section aria-labelledby="fx-cut-title">
                <h3 id="fx-cut-title" className="fx-heading">Take out <span>tap, or hold for a moment</span></h3>
                <CutButtons />
              </section>
            </div>
            <WalkButton onClick={() => setWalking(true)} />
            <div className={lockedClass(locked)} inert={locked}>
              <Moods />
              <Amounts />
            </div>
            <Karaoke onClose={onClose} />
            <AlsoOn />
            {hasMidi() && <MidiOptions visible={open} />}
          </div>
          <Footer onClose={onClose} />
        </div>
      </InPanel.Provider>
    </PlayerPanel>
  );
}

const lockedClass = (locked: boolean) => (locked ? "fx-part opacity-40" : "fx-part");

/** In a Jam the effects are for everyone, and not everyone may change them. */
function WhoseEffects() {
  const dj = useJamStore(djName);
  const locked = useJamStore(effectsLocked);
  if (dj === null) return null;
  return <p role="status" className="text-xs text-muted-foreground">{locked ? `${dj} is the DJ of this Jam. You hear their effects, and only they can change them.` : "Everyone in the Jam hears what you change here. Quieter vocals are only for you."}</p>;
}

function Header({ onClose }: { onClose: () => void }) {
  const on = useEffectsStore((s) => anyEffect(s.effects) || s.effects.resonance !== NO_EFFECTS.resonance);
  const speed = useAppStore((s) => s.playbackSpeed);
  const reset = () => {
    useEffectsStore.getState().reset();
    useAppStore.getState().setPlaybackSpeed(1);
  };
  return (
    <div className="flex shrink-0 items-center gap-1 py-2.5 pl-5 pr-3">
      <h2 className="mr-auto text-base font-semibold leading-tight">Effects</h2>
      <Button variant="ghost" size="sm" disabled={!on && speed === 1} onClick={reset}><RotateCcw /> Reset all</Button>
      <Button aria-label="Close effects" variant="ghost" size="icon-sm" className="rounded-full" onClick={onClose}><X /></Button>
    </div>
  );
}

const percent = (value: number) => (value === 0 ? "Off" : `${Math.round(value * 100)}%`);

function Filter() {
  const filter = useEffectsStore((s) => s.effects.filter);
  const resonance = useEffectsStore((s) => s.effects.resonance);
  const { setEffects } = useEffectsStore.getState();
  return (
    <section aria-label="Filter" className="fx-module">
      <div className="fx-module-top">
        <h3 className="fx-heading">Filter</h3>
        <output className="fx-readout tabular-nums">{filterText(filter)}</output>
      </div>
      <FilterKnob />
      <div aria-hidden className="fx-knob-words"><span>Less treble</span><span>Less bass</span></div>
      <SliderRow label="Resonance" value={resonance} shown={`${Math.round(resonance * 100)}%`} min={0} max={1} step={0.01} onChange={(value) => setEffects({ resonance: value })} />
    </section>
  );
}

const PAD_UP = [{ id: "echo", label: "Echo" }, { id: "reverb", label: "Reverb" }] as const;

function Pad() {
  const padUp = useEffectPrefs((s) => s.padUp);
  const keeps = useEffectPrefs((s) => s.padKeeps);
  const set = useEffectPrefs((s) => s.set);
  return (
    <section aria-label="Pad" className="fx-module">
      <div className="fx-module-top">
        <h3 className="fx-heading">Pad</h3>
        <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground" title="Leaves the effects on after you let go">
          Keep <Switch aria-label="Keep the pad's effects after letting go" checked={keeps} onCheckedChange={(padKeeps) => set({ padKeeps })} />
        </label>
      </div>
      <EffectsPad />
      <div className="flex justify-center"><Segmented label="Up on the pad" options={PAD_UP} value={padUp} onChange={(next) => set({ padUp: next })} /></div>
    </section>
  );
}

function Moods() {
  const mood = useEffectsStore((s) => s.mood);
  const { toggleMood } = useEffectsStore.getState();
  return (
    <section aria-labelledby="fx-mood-title">
      <h3 id="fx-mood-title" className="fx-heading">Moods</h3>
      <div role="group" aria-labelledby="fx-mood-title" className="flex flex-wrap gap-1.5">
        {MOODS.map(({ id, label }) => (
          <button key={id} type="button" aria-pressed={mood === id} className="fx-chip" onClick={() => toggleMood(id)}>
            <span aria-hidden className="fx-light" />{label}
          </button>
        ))}
      </div>
    </section>
  );
}

const AMOUNTS = [
  { id: "reverb", label: "Reverb" },
  { id: "echo", label: "Echo" },
  { id: "warmth", label: "Warmth" },
  { id: "orbit", label: "8D, around your head" },
  { id: "radio", label: "Old radio" },
] as const satisfies { id: keyof Effects; label: string }[];

function Amounts() {
  const effects = useEffectsStore((s) => s.effects);
  const { setEffects } = useEffectsStore.getState();
  return (
    <section aria-label="More effects" className="fx-amounts">
      {AMOUNTS.map(({ id, label }) => (
        <SliderRow key={id} label={label} value={effects[id]} shown={percent(effects[id])} min={0} max={1} step={0.01} onChange={(value) => setEffects({ [id]: value })} />
      ))}
    </section>
  );
}

/** Effects with controls somewhere else, so it's clear why the button says something is on. */
function AlsoOn() {
  const compressor = useEffectsStore((s) => s.effects.compressor);
  const { setEffects } = useEffectsStore.getState();
  const gate = useEffectsStore((s) => s.effects.gate !== null);
  if (!compressor.on && !gate) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      Also on:
      {compressor.on && <OffChip label="Compressor" onClick={() => setEffects({ compressor: { ...compressor, on: false } })} />}
      {gate && <OffChip label="Step gate" onClick={() => setEffects({ gate: null })} />}
    </div>
  );
}

function OffChip({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" className="fx-chip fx-chip-small" title={`Turn off ${label}`} aria-label={`Turn off ${label}`} onClick={onClick}>{label}<X aria-hidden /></button>;
}

/** What people change to sing along, together. The Karaoke page has the same beside the lyrics. */
function Karaoke({ onClose }: { onClose: () => void }) {
  const openPage = () => {
    onClose();
    const { navigate, setAmbientOpen } = useAppStore.getState();
    setAmbientOpen(false);
    navigate({ type: "lyrics" });
  };
  return (
    <section aria-labelledby="fx-karaoke-title" className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 id="fx-karaoke-title" className="fx-heading">Karaoke, speed and pitch</h3>
        <Button variant="ghost" size="sm" onClick={openPage}><Mic2 /> Open Karaoke</Button>
      </div>
      <QuieterVocals />
      <Speed />
      <Pitch />
    </section>
  );
}

function Footer({ onClose }: { onClose: () => void }) {
  const equalizerOn = useAppStore((s) => s.equalizerOn);
  const openEqualizer = () => {
    onClose();
    const { navigate, setAmbientOpen } = useAppStore.getState();
    setAmbientOpen(false);
    navigate({ type: "settings", tab: "sound" });
  };
  return (
    <div className="shrink-0 border-t border-border/60 p-2">
      <Button variant="ghost" size="sm" className="w-full" onClick={openEqualizer}><SlidersVertical /> Equalizer and crossfade{equalizerOn && <span className="text-primary">Equalizer on</span>}</Button>
    </div>
  );
}
