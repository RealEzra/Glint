import { type ComponentType, type PointerEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BunniesLying, BunniesSitting } from "@/components/party/Bunnies";
import { LunaSitting, LunaSleeping } from "@/components/party/Luna";
import { PartyHats, useShelfFull } from "@/components/party/FullShelf";
import { useMet } from "@/components/party/Met";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useBuildPhase } from "@/hooks/useBuildPhase";
import { useMusicPulse } from "@/hooks/useMusicPulse";
import { usePartyStore } from "@/lib/party/partyStore";
import { afterPetting, choiceOf, type Pet, PET_CHOICES, type PetChoice, petComesBy, type PetMood, petNext, PETS, whoComesBy } from "@/lib/party/surprises";
import { useAppStore } from "@/store/appStore";
import { useExtrasStore } from "@/store/extrasStore";
import { usePlayerStore } from "@/store/playerStore";

/**
 * Luna, or Quinn and Chunky, sit on the player bar for a while. Typing a name calls them, "pet" calls anyone, and very
 * rarely they come by themselves. While the music is paused or someone focuses they nap, and while the Ambient player covers the bar, they wait.
 */
export function PlayerPets() {
  const pets = usePartyStore((s) => s.pets);
  const callPets = usePartyStore((s) => s.callPets);
  const song = usePlayerStore((s) => s.track?.id);
  useEffect(() => {
    if (song && usePartyStore.getState().pets.length === 0 && petComesBy(Math.random())) callPets(whoComesBy(Math.random()));
  }, [song, callPets]);

  // Turning the surprises off sends them away for good, with their prints
  useEffect(() => () => {
    usePartyStore.getState().sendPetsAway();
    usePartyStore.setState({ petted: null });
  }, []);

  // Inside the bar, so they move along with it in every theme
  const covered = useAppStore((s) => s.ambientOpen);
  const bar = pets.length > 0 && !covered ? document.querySelector(".glint-player-bar") : null;
  return bar && createPortal(<Pets pets={pets} />, bar);
}

const HOLD_MS = 450;
/** A finger that moves further than this doesn't hold still. */
const STILL_PX = 10;

/** Right-click them or hold a finger on them to choose who's here. */
function Pets({ pets }: { pets: readonly Pet[] }) {
  const callPets = usePartyStore((s) => s.callPets);
  const [choosing, setChoosing] = useState(false);
  const place = useBuildPhase<HTMLDivElement>();
  const press = useRef<{ x: number; y: number; timer: number; held: boolean } | null>(null);
  const endPress = () => window.clearTimeout(press.current?.timer);
  useEffect(() => () => window.clearTimeout(press.current?.timer), []);

  const onPointerDown = (e: PointerEvent) => {
    endPress();
    press.current = null;
    if (e.pointerType !== "touch") return;
    const timer = window.setTimeout(() => {
      if (press.current) press.current.held = true;
      setChoosing(true);
    }, HOLD_MS);
    press.current = { x: e.clientX, y: e.clientY, timer, held: false };
  };
  const onPointerMove = (e: PointerEvent) => {
    const p = press.current;
    if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > STILL_PX) endPress();
  };

  return (
    <div
      ref={place}
      className="party-pets"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endPress}
      onPointerCancel={endPress}
      onContextMenu={(e) => {
        e.preventDefault();
        // The menu's own right-clicks come through here too
        if (!press.current && e.currentTarget.contains(e.target as Node)) setChoosing(true);
      }}
      onClickCapture={(e) => {
        // Letting go after holding isn't petting
        if (press.current?.held && e.currentTarget.contains(e.target as Node)) e.stopPropagation();
        press.current = null;
      }}
    >
      {PETS.filter((pet) => pets.includes(pet)).map((pet) => <PetOnBar key={pet} pet={pet} stay={choosing} />)}
      <DropdownMenu open={choosing} onOpenChange={setChoosing}>
        <DropdownMenuTrigger asChild>
          <span aria-hidden tabIndex={-1} className="pointer-events-none absolute inset-0" />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side="top"
          align="center"
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            place.current?.querySelector("button")?.focus({ preventScroll: true });
          }}
        >
          <DropdownMenuLabel>Who keeps you company?</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={choiceOf(pets) ?? ""} onValueChange={(who) => callPets(who as PetChoice)}>
            {PET_CHOICES.map(({ id, name }) => <DropdownMenuRadioItem key={id} value={id}>{name}</DropdownMenuRadioItem>)}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

interface Look {
  label: string;
  Awake: ComponentType<{ oneEye?: boolean }>;
  Asleep: ComponentType<{ oneEye?: boolean }>;
  thanks: string;
}
const LOOKS: Record<Pet, Look> = {
  luna: { label: "Pet Luna", Awake: LunaSitting, Asleep: LunaSleeping, thanks: "purrr…" },
  // What a bunny's happy jump is called
  bunnies: { label: "Pet Quinn and Chunky", Awake: () => <BunniesSitting />, Asleep: () => <BunniesLying />, thanks: "binky!" },
};

/** They look at each other for a moment before they go. */
const PUT_AWAY_MS = 1600;

function PetOnBar({ pet, stay }: { pet: Pet; stay: boolean }) {
  const sendAway = usePartyStore((s) => s.sendPetsAway);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const [mood, setMood] = useState<PetMood>("sitting");
  const ref = useRef<HTMLButtonElement | null>(null);
  const hush = usePartyStore((s) => s.hush);
  const hats = useShelfFull();
  useMet(pet);
  const sharing = usePartyStore((s) => s.sharing) && pet === "bunnies";
  const startled = usePartyStore((s) => s.startled);
  // Still drawn while they put them away
  const [buds, setBuds] = useState(sharing);
  useMusicPulse(ref, isPlaying && !hush && !startled && mood === "sitting");
  const focusing = useExtrasStore((s) => s.pomodoroRunning && s.pomodoroMode === "focus");

  useEffect(() => {
    const next = petNext(mood, isPlaying, focusing);
    // Nobody leaves while you choose
    if (!next || (stay && next.mood === "leaving")) return;
    // Neither of them would leave with half a pair of earphones
    const then = sharing && next.mood === "leaving" ? "sitting" : next.mood;
    const timer = window.setTimeout(() => (then === "gone" ? sendAway(pet) : setMood(then)), next.afterMs);
    return () => window.clearTimeout(timer);
  }, [mood, isPlaying, focusing, stay, sharing, pet, sendAway]);
  useEffect(() => {
    if (sharing) return setBuds(true);
    if (!buds) return;
    const timer = window.setTimeout(() => setMood("leaving"), PUT_AWAY_MS);
    return () => window.clearTimeout(timer);
  }, [sharing, buds]);

  const pat = () => {
    setMood(afterPetting);
    usePartyStore.getState().setPetted(pet);
  };
  const { label, Awake, Asleep, thanks } = LOOKS[pet];
  return (
    <button ref={ref} type="button" aria-label={label} data-pet={pet} data-mood={mood} data-still={hush} data-sharing={sharing || undefined} data-startled={startled ?? undefined} className="party-pet" onClick={pat}>
      {mood === "napping" || mood === "dreaming" ? <Asleep oneEye={startled !== null} /> : <>{hats && <PartyHats pet={pet} />}{buds ? <BunniesSitting earphones={sharing} /> : <Awake oneEye={startled !== null} />}</>}
      {mood === "napping" && <span aria-hidden className="party-zzz"><i>z</i><i>z</i><i>z</i></span>}
      {mood === "purring" && <span role="status" className="party-purr">{sharing ? "purrr…" : thanks}</span>}
      {startled === "thump" && pet === "bunnies" && mood === "sitting" && <span aria-hidden className="party-purr">thump!</span>}
      {/* Bunnies purr too, with their teeth */}
      {mood === "dreaming" && <span role="status" className="party-purr">purrr…</span>}
    </button>
  );
}
