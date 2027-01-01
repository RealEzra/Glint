import { type RefObject, useEffect } from "react";
import { subscribePulse } from "@/lib/audio/pulse";
import { type Pulse, STILL } from "@/lib/audio/pulseTracker";
import { useAudioVisualizerStore } from "@/lib/audio/systemAudioVisualizer";
import { useReducedMotion } from "@/lib/motion";
import { useAppStore } from "@/store/appStore";

/**
 * Lets an element move with the music. Sets --beat, --energy and --mood on it, each from 0 to 1, without rendering.
 * They already include the strength from Settings, and stay 0 while Glint doesn't listen or motion is reduced.
 * Set them on the smallest element that needs them, since everything inside is styled again on each change.
 */
export function useMusicPulse(ref: RefObject<HTMLElement | null>, enabled = true) {
  const listening = useAudioVisualizerStore((s) => s.active);
  const strength = useAppStore((s) => s.pulseStrength);
  const followMood = useAppStore((s) => s.followMood);
  const motion = useAppStore((s) => s.ambientMotion && s.animationPreset !== "minimal");
  const reduced = useReducedMotion();
  const on = enabled && listening && motion && !reduced && strength > 0;

  useEffect(() => {
    const el = ref.current;
    if (!el || !on) return;
    const show = ({ beat, energy, mood }: Pulse) => {
      el.style.setProperty("--beat", Math.min(1, beat * strength).toFixed(3));
      el.style.setProperty("--energy", Math.min(1, energy * strength).toFixed(3));
      el.style.setProperty("--mood", (followMood ? Math.min(1, mood * strength) : 0).toFixed(3));
    };
    const off = subscribePulse(show);
    el.toggleAttribute("data-pulsing", true);
    return () => {
      off();
      el.toggleAttribute("data-pulsing", false);
      show(STILL);
    };
  }, [ref, on, strength, followMood]);
}
