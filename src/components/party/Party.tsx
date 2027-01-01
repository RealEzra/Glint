import { useEffect, useLayoutEffect, useRef } from "react";
import { AmbientWeather, ShootingStar } from "@/components/party/AmbientWeather";
import { DustWatch } from "@/components/party/CoverDust";
import { DiscoBall } from "@/components/party/DiscoBall";
import { MilestoneCard } from "@/components/party/MilestoneCard";
import { PlayerCat } from "@/components/party/PlayerCat";
import { useMusicPulse } from "@/hooks/useMusicPulse";
import { SecretKeys } from "@/lib/party/keys";
import { usePartyStore } from "@/lib/party/partyStore";
import { followPartyMode } from "@/lib/party/rainbowPainter";
import { toggleParty } from "@/lib/party/toggleParty";
import { isCovered, isTyping } from "@/lib/playerKeys";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

// Here instead of in the component, because the mini widget's window has colors too but not this component.
// Streams have a transparent page of their own, which gets its color from the main window.
if (new URLSearchParams(window.location.search).get("mode") !== "obs") followPartyMode();

/** Party mode and the small surprises, on every page. */
export function Party() {
  const party = useAppStore((s) => s.partyMode);
  const surprises = useAppStore((s) => s.surprises);
  const ambientOpen = useAppStore((s) => s.ambientOpen);
  useSecrets();
  return (
    <>
      {party && <Wash />}
      {surprises && (
        <>
          <AmbientWeather open={ambientOpen} />
          <ShootingStar open={ambientOpen} />
          <DiscoBall open={ambientOpen} />
          <DustWatch />
          <PlayerCat />
        </>
      )}
      <MilestoneCard quiet={!surprises} />
    </>
  );
}

/** The rainbow behind every page. rainbowPainter draws it. */
function Wash() {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const covered = useAppStore((s) => s.ambientOpen);
  useMusicPulse(ref, isPlaying && !covered);
  useLayoutEffect(() => {
    const page = ref.current?.parentElement;
    page?.setAttribute("data-party-page", "");
    return () => page?.removeAttribute("data-party-page");
  }, []);
  return <canvas ref={ref} aria-hidden className="party-wash" />;
}

/** Listens for secret words and keys anywhere outside text fields. */
function useSecrets() {
  useEffect(() => {
    const keys = new SecretKeys();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target) || isCovered()) return;
      const secret = keys.press(e.key, performance.now());
      if (keys.inCode) e.preventDefault();
      if (secret === "cat") usePartyStore.getState().callCat();
      else if (secret) toggleParty();
    };
    // Before anything else can stop the key from getting here
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);
}
