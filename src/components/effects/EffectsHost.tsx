import { useEffect } from "react";
import { BuildGlow } from "@/components/effects/BuildGlow";
import { useEffectsWork } from "@/lib/effects/available";
import { climbSpeed, cutKey, holdKey, loopedBack, msUntilLoop } from "@/lib/effects/controls";
import { pressCut, releaseCut } from "@/lib/effects/cuts";
import { restoreLayout, stopKaraoke } from "@/lib/effects/karaoke";
import { reconnectMidi } from "@/lib/effects/midiController";
import { useEffectPrefs } from "@/lib/effects/prefs";
import { isCovered, isKeyTaken } from "@/lib/playerKeys";
import { useAppStore } from "@/store/appStore";
import { useEffectsStore } from "@/store/effectsStore";
import { useExtrasStore } from "@/store/extrasStore";
import { useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";

/** Keys, MIDI and everything else about effects that works on every page. */
export function EffectsHost() {
  const works = useEffectsWork();
  const karaoke = useEffectsStore((s) => s.effects.lessVocals > 0);

  useEffect(() => {
    if (!karaoke) restoreLayout();
  }, [karaoke]);

  useEffect(() => {
    if (!works) return;
    void reconnectMidi();
    const stops = [listenToKeys(), releaseWhenAway(), watchLoop()];
    return () => {
      stops.forEach((stop) => stop());
      useEffectsStore.getState().releaseAll();
      stopKaraoke();
    };
  }, [works]);

  return works ? <BuildGlow /> : null;
}

/** Holding 1 to 7 holds an effect, and 8 to 0 take out a part of the song. */
function listenToKeys() {
  const down = new Map<string, () => void>();
  const onDown = (e: KeyboardEvent) => {
    if (e.repeat || isKeyTaken(e) || isCovered() || useAppStore.getState().miniMode) return;
    const effect = holdKey(e);
    const cut = cutKey(e);
    if (!effect && !cut) return;
    e.preventDefault();
    if (effect) {
      down.set(e.code, () => useEffectsStore.getState().release(effect));
      useEffectsStore.getState().press(effect);
    } else if (cut) {
      down.set(e.code, () => releaseCut(cut));
      pressCut(cut);
    }
  };
  const onUp = (e: KeyboardEvent) => {
    down.get(e.code)?.();
    down.delete(e.code);
  };
  const onBlur = () => {
    down.forEach((letGo) => letGo());
    down.clear();
  };
  window.addEventListener("blur", onBlur);
  window.addEventListener("keydown", onDown);
  // Before anything on the page can stop it
  window.addEventListener("keyup", onUp, true);
  return () => {
    window.removeEventListener("blur", onBlur);
    window.removeEventListener("keydown", onDown);
    window.removeEventListener("keyup", onUp, true);
  };
}

/** Another window gets the key or button that would let go. */
function releaseWhenAway() {
  const release = () => useEffectsStore.getState().releaseAll();
  const onHide = () => document.hidden && release();
  window.addEventListener("blur", release);
  document.addEventListener("visibilitychange", onHide);
  return () => {
    window.removeEventListener("blur", release);
    document.removeEventListener("visibilitychange", onHide);
  };
}

/** Goes back to A right when B comes. The check for other players only looks once a second. */
export function watchLoop() {
  let timer = 0;
  const ends = () => {
    const { loopA, loopB } = useExtrasStore.getState();
    return `${loopA} ${loopB}`;
  };
  let known = ends();
  const plan = () => {
    window.clearTimeout(timer);
    const { track, isPlaying, progressMs, progressUpdatedAt, speed } = usePlayerStore.getState();
    const { loopTrackId, loopA, loopB } = useExtrasStore.getState();
    if (!isPlaying || !track || loopTrackId !== track.id || loopA === null || loopB === null) return;
    const wait = msUntilLoop({ progressMs, progressUpdatedAt, speed }, loopB, Date.now());
    // The position comes in often, so there's a closer look before the end
    if (wait !== null && wait < 1500) timer = window.setTimeout(() => void usePlayerStore.getState().seek(loopA), wait);
  };
  const stopPlayer = usePlayerStore.subscribe((now, before) => {
    if (now.progressMs === before.progressMs && now.isPlaying === before.isPlaying && now.speed === before.speed && now.track === before.track) return;
    // A new loop also starts with a jump back, but nobody has played it yet
    const sameLoop = known === ends();
    known = ends();
    if (now.track?.id === before.track?.id && sameLoop) speedUp(before.progressMs, now.progressMs);
    plan();
  });
  const stopExtras = useExtrasStore.subscribe(plan);
  plan();
  return () => {
    window.clearTimeout(timer);
    stopPlayer();
    stopExtras();
  };
}

function speedUp(beforeMs: number, nowMs: number) {
  const { climbing, setClimbing } = useEffectPrefs.getState();
  const { loopTrackId, loopA, loopB } = useExtrasStore.getState();
  if (!climbing || loopA === null || loopB === null || usePlayerStore.getState().track?.id !== loopTrackId) return;
  if (!loopedBack(beforeMs, nowMs, loopA, loopB)) return;
  const { playbackSpeed, setPlaybackSpeed } = useAppStore.getState();
  const next = climbSpeed(playbackSpeed);
  if (next !== playbackSpeed) setPlaybackSpeed(next);
  if (next < 1) return;
  setClimbing(false);
  useMessageStore.getState().show("You're at normal speed now");
}
