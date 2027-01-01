import { useEffect } from "react";
import { RotateCcw } from "lucide-react";
import { ChoiceGrid, Segmented, SettingRow, SliderRow, SwitchRow, type Choice } from "@/components/settings/controls";
import { Button } from "@/components/ui/button";
import { chooseOutput, findOutputs, useOutputStore } from "@/lib/local/outputDevice";
import type { EvenVolume } from "@/lib/local/replayGain";
import { EQUALIZER_BANDS, EQUALIZER_PRESETS, MAX_BAND_DB, MAX_SPEED, MIN_SPEED } from "@/lib/local/sound";
import { MAX_CROSSFADE, TRANSITION_STYLES, type TransitionStyle } from "@/lib/local/transitions";
import { isAndroidRuntime } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";

const EVEN_VOLUME_OPTIONS: Choice<EvenVolume>[] = [
  { id: "off", label: "Off" },
  { id: "song", label: "By song" },
  { id: "album", label: "By album" },
];

export function SoundOptions() {
  const equalizerOn = useAppStore((s) => s.equalizerOn);
  const setEqualizerOn = useAppStore((s) => s.setEqualizerOn);
  const mode = useAppStore((s) => s.evenVolume);
  const setMode = useAppStore((s) => s.setEvenVolume);
  const output = useOutputStore((s) => s.current);
  useEffect(() => void findOutputs(), []);
  return (
    <>
      <OutputOption />
      <SwitchRow
        id="setting-equalizer"
        label="Equalizer"
        desc={`Changes how songs from your library sound. It doesn't affect other apps.${output ? ` Each device keeps its own, and this one is for ${output}.` : ""}`}
        checked={equalizerOn}
        onChange={setEqualizerOn}
      />
      {equalizerOn && <EqualizerBands />}
      <SpeedOption />
      {!isAndroidRuntime() && <CrossfadeOption />}
      {!isAndroidRuntime() && <TransitionOption />}
      <SettingRow
        stacked
        id="setting-even-volume"
        label="Even out volume"
        desc="Plays songs from your library about equally loud, using the ReplayGain values in their files, or what Glint measured. Songs without either are turned down a little. By album keeps the quiet songs on an album quiet."
      >
        <Segmented label="Even out volume" options={EVEN_VOLUME_OPTIONS} value={mode} onChange={setMode} />
      </SettingRow>
    </>
  );
}

/** The system's own device has no name of its own. */
const SYSTEM = "";

function OutputOption() {
  const { canChoose, outputs, chosen, current } = useOutputStore();
  if (!canChoose || (outputs.length < 2 && !chosen)) return null;
  const away = chosen !== null && !outputs.some((o) => o.name === chosen);
  return (
    <SettingRow
      stacked
      id="setting-output-device"
      label="Play songs through"
      desc={away
        ? `${chosen} isn't connected. Songs play through ${current ?? "your system's device"} until it's back.`
        : "Where songs from your library come out. Other apps stay where they are."}
    >
      <select
        aria-label="Play songs through"
        value={chosen ?? SYSTEM}
        onChange={(e) => chooseOutput(e.target.value || null)}
        className="h-8 w-full max-w-sm truncate rounded-lg border border-border bg-background px-2 text-xs"
      >
        <option value={SYSTEM}>Same as the system</option>
        {away && <option value={chosen}>{chosen} (not connected)</option>}
        {outputs.map((o) => <option key={o.id} value={o.name}>{o.name}</option>)}
      </select>
    </SettingRow>
  );
}

function CrossfadeOption() {
  const crossfade = useAppStore((s) => s.crossfade);
  const setCrossfade = useAppStore((s) => s.setCrossfade);
  return (
    <SettingRow
      stacked
      id="setting-crossfade"
      label="Blend songs together"
      desc="Fades each song from your library into the next. Songs that follow each other on an album still play one after another without a pause."
    >
      <SliderRow label="Crossfade" value={crossfade} shown={crossfade === 0 ? "Off" : `${crossfade} s`} min={0} max={MAX_CROSSFADE} step={1} onChange={setCrossfade} />
    </SettingRow>
  );
}

const TRANSITION_DESCS: Record<TransitionStyle, string> = {
  smooth: "One song gets quieter while the next gets louder.",
  auto: "Picks what fits both songs.",
  sweep: "The last song loses its highs or its bass while the next one opens up.",
  echo: "The last song leaves in an echo.",
  tape: "The last song slows down like a tape that stops.",
  vinyl: "The last song slows down like a record without power.",
  beat: "Lines up the beats when Glint knows both tempos and they're close. Otherwise it's a filter sweep.",
  static: "Like turning the dial of an old radio.",
};

function TransitionOption() {
  const crossfade = useAppStore((s) => s.crossfade);
  const transition = useAppStore((s) => s.transition);
  const setTransition = useAppStore((s) => s.setTransition);
  if (crossfade === 0) return null;
  return (
    <SettingRow stacked id="setting-transition" label="How songs blend" desc={TRANSITION_DESCS[transition]}>
      <ChoiceGrid label="How songs blend" options={TRANSITION_STYLES} value={transition} onChange={setTransition} className="grid-cols-2 sm:grid-cols-4" />
    </SettingRow>
  );
}

const hertzLabel = (hertz: number) => (hertz < 1000 ? `${hertz} Hz` : `${hertz / 1000} kHz`);

function EqualizerBands() {
  const gains = useAppStore((s) => s.equalizerGains);
  const setGains = useAppStore((s) => s.setEqualizerGains);
  const preset = EQUALIZER_PRESETS.find((p) => p.gains.every((db, i) => db === gains[i]));
  return (
    <div className="space-y-4">
      <ChoiceGrid
        label="Equalizer presets"
        options={EQUALIZER_PRESETS}
        value={preset?.id ?? ""}
        onChange={(id) => setGains(EQUALIZER_PRESETS.find((p) => p.id === id)!.gains)}
        className="grid-cols-2 sm:grid-cols-4"
      />
      <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-5">
        {EQUALIZER_BANDS.map((hertz, i) => (
          <SliderRow
            key={hertz}
            label={hertzLabel(hertz)}
            value={gains[i]}
            shown={`${gains[i] > 0 ? "+" : ""}${gains[i]} dB`}
            min={-MAX_BAND_DB}
            max={MAX_BAND_DB}
            step={1}
            onChange={(db) => setGains(gains.map((old, j) => (j === i ? db : old)))}
          />
        ))}
      </div>
    </div>
  );
}

function SpeedOption() {
  const speed = useAppStore((s) => s.playbackSpeed);
  const setSpeed = useAppStore((s) => s.setPlaybackSpeed);
  return (
    <SettingRow stacked id="setting-playback-speed" label="Playback speed" desc="For songs from your library. The pitch stays the same.">
      <div className="flex items-end gap-3">
        <div className="min-w-0 flex-1">
          <SliderRow label="Speed" value={speed} shown={`${speed}×`} min={MIN_SPEED} max={MAX_SPEED} step={0.05} onChange={(v) => setSpeed(Math.round(v * 100) / 100)} />
        </div>
        <Button variant="outline" size="sm" className="shrink-0" disabled={speed === 1} onClick={() => setSpeed(1)}><RotateCcw /> Normal</Button>
      </div>
    </SettingRow>
  );
}
