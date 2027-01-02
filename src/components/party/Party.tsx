import { useEffect, useLayoutEffect, useRef } from "react";
import { AmbientWeather, ShootingStar } from "@/components/party/AmbientWeather";
import { SongWatch } from "@/components/party/CoverDust";
import { DiscoBall } from "@/components/party/DiscoBall";
import { Earphones } from "@/components/party/Earphones";
import { FullMoon } from "@/components/party/FullMoon";
import { FullShelf } from "@/components/party/FullShelf";
import { Halloween } from "@/components/party/Halloween";
import { HiddenTrack } from "@/components/party/HiddenTrack";
import { Hush } from "@/components/party/Hush";
import { LastCall } from "@/components/party/LastCall";
import { MilestoneCard } from "@/components/party/MilestoneCard";
import { NewYear } from "@/components/party/NewYear";
import { PlayerPets } from "@/components/party/PlayerPets";
import { Rainbow } from "@/components/party/Rainbow";
import { Startle } from "@/components/party/Startle";
import { Sunrise } from "@/components/party/Sunrise";
import { useMusicPulse } from "@/hooks/useMusicPulse";
import { SecretKeys } from "@/lib/party/keys";
import { usePartyStore } from "@/lib/party/partyStore";
import { followPartyMode } from "@/lib/party/rainbowPainter";
import { petsCalled } from "@/lib/party/surprises";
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
          <NewYear open={ambientOpen} />
          <ShootingStar open={ambientOpen} />
          <DiscoBall open={ambientOpen} />
          <SongWatch />
          <Hush />
          <HiddenTrack open={ambientOpen} />
          <Rainbow open={ambientOpen} />
          <Halloween open={ambientOpen} />
          <Sunrise open={ambientOpen} />
          <LastCall open={ambientOpen} />
          <FullMoon open={ambientOpen} />
          <FullShelf />
          <Earphones />
          <PlayerPets />
          <Startle />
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

/** "luna" starts with the key for the lyrics, so they'd stay open after calling her. */
function undoLyricsKey(before: ReturnType<typeof useAppStore.getState>) {
  const now = useAppStore.getState();
  if (before.route.type !== "lyrics" && now.route.type === "lyrics") now.goBack();
  else if (before.route.type === "lyrics" && now.route.type !== "lyrics") now.navigate(before.route);
  if (now.ambientLyrics !== before.ambientLyrics) now.setAmbientLyrics(before.ambientLyrics);
  if (now.ambientOpen !== before.ambientOpen) now.setAmbientOpen(before.ambientOpen);
}

/** Listens for secret words and keys anywhere outside text fields. */
function useSecrets() {
  useEffect(() => {
    const keys = new SecretKeys();
    let beforeL = useAppStore.getState();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target) || isCovered()) return;
      if (e.key.toLowerCase() === "l") beforeL = useAppStore.getState();
      const secret = keys.press(e.key, performance.now());
      if (keys.inCode) e.preventDefault();
      if (secret === "luna") undoLyricsKey(beforeL);
      const pets = secret && petsCalled(secret);
      if (pets) usePartyStore.getState().callPets(pets);
      else if (secret) toggleParty();
    };
    // Before anything else can stop the key from getting here
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);
}
