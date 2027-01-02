import { create } from "zustand";
import { anyPets, type Award, type Pet, type PetChoice, petsOf, readReached } from "@/lib/party/surprises";
import { simulations } from "@/lib/dev/simulating";
import { readFound, SHELF, type Surprise } from "@/lib/party/shelf";
import { useAppStore } from "@/store/appStore";

const REACHED_KEY = "glint_milestone_v1";
const FOUND_KEY = "glint_found_v1";
/** What was really found, while the dev tools have unlocked everything. */
const OWN_KEY = "glint_found_own_v1";
const CELEBRATED_KEY = "glint_full_shelf_v1";

interface PartyStore {
  /** Who sits on the player bar. */
  pets: readonly Pet[];
  /** Whoever else was there makes room. */
  callPets: (who: PetChoice | "any") => void;
  /** Without a name, all of them. */
  sendPetsAway: (pet?: Pet) => void;
  /** The bunnies have earphones in, one each. */
  sharing: boolean;
  /** The disco ball is on its way down. Luna takes a look. */
  disco: boolean;
  /** Something gave them a fright, and they listen until the next beat. */
  startled: "frozen" | "thump" | null;
  /** Who was petted last since Glint started. They leave prints in the lyrics. */
  petted: Pet | null;
  setPetted: (pet: Pet) => void;
  /** The song that has dust on its cover. */
  dusty: string | null;
  setDusty: (song: string | null) => void;
  /** The dust is off, and doesn't come back when the same song starts again. */
  cleanDust: () => void;
  /** The song that was played so often that its record is made of metal. */
  award: (Award & { song: string }) | null;
  setAward: (award: (Award & { song: string }) | null) => void;
  /** A quiet line about the song that plays. */
  note: { song: string; text: string } | null;
  setNote: (note: { song: string; text: string } | null) => void;
  /** A piece of silence plays, and everything holds still. */
  hush: boolean;
  setHush: (hush: boolean) => void;
  /** The highest number of plays that was celebrated or passed. */
  reached: number;
  setReached: (reached: number) => void;
  /** The surprises that were seen on this device, in that order. */
  found: readonly Surprise[];
  meet: (surprise: Surprise) => void;
}

function savedReached(): number {
  try {
    return readReached(localStorage.getItem(REACHED_KEY));
  } catch {
    return 0;
  }
}

function saveFound(found: readonly Surprise[]) {
  try {
    localStorage.setItem(FOUND_KEY, JSON.stringify(found));
  } catch {
    // Then it's only known until Glint closes
  }
}

function savedFound(): Surprise[] {
  try {
    const saved = localStorage.getItem(FOUND_KEY);
    const found = readFound(saved, savedReached());
    // From now on it's written down, so a history that's added later proves nothing
    if (saved === null) saveFound(found);
    return found;
  } catch {
    return [];
  }
}

/** Songs that were wiped since Glint started. They may not have played for long enough to be in the history. */
const cleaned = new Set<string>();

export const usePartyStore = create<PartyStore>((set, get) => ({
  pets: [],
  callPets: (who) => {
    if (useAppStore.getState().surprises) set({ pets: petsOf(who === "any" ? anyPets(get().pets, Math.random()) : who) });
  },
  sendPetsAway: (pet) => set({ pets: pet ? get().pets.filter((p) => p !== pet) : [] }),
  sharing: false,
  disco: false,
  startled: null,
  petted: null,
  setPetted: (pet) => set({ petted: pet }),
  dusty: null,
  setDusty: (song) => set({ dusty: song && !cleaned.has(song) ? song : null }),
  cleanDust: () => {
    const { dusty } = get();
    if (dusty) cleaned.add(dusty);
    set({ dusty: null });
  },
  award: null,
  setAward: (award) => set({ award }),
  note: null,
  setNote: (note) => set({ note }),
  hush: false,
  setHush: (hush) => set({ hush }),
  reached: savedReached(),
  setReached: (reached) => {
    set({ reached });
    try {
      localStorage.setItem(REACHED_KEY, String(reached));
    } catch {
      // Then it's only known until Glint closes
    }
  },
  found: savedFound(),
  meet: (surprise) => {
    // What the dev tools brought wasn't found
    if (simulations().length > 0) return;
    const own = readOwn();
    if (own && !own.found.includes(surprise)) saveOwn({ ...own, found: [...own.found, surprise] });
    if (get().found.includes(surprise)) return;
    // Another window may have met someone in the meantime
    const found = [...new Set([...get().found, ...savedFound(), surprise])];
    set({ found });
    saveFound(found);
  },
}));

interface Own {
  found: Surprise[];
  party: boolean;
  celebrated: boolean;
}

function readOwn(): Own | null {
  try {
    const saved = localStorage.getItem(OWN_KEY);
    if (saved === null) return null;
    const own = JSON.parse(saved) as Partial<Own> | null;
    return { found: readFound(JSON.stringify(own?.found ?? []), 0), party: own?.party === true, celebrated: own?.celebrated === true };
  } catch {
    return null;
  }
}

const saveOwn = (own: Own) => localStorage.setItem(OWN_KEY, JSON.stringify(own));

/** For the dev tools. What was really found is kept, so `lockAgain` can bring it back. */
export function unlockAll() {
  const { applyPrefs, partyFound } = useAppStore.getState();
  // Throws when it can't be saved, before anything has changed
  if (!readOwn()) saveOwn({ found: savedFound(), party: partyFound, celebrated: localStorage.getItem(CELEBRATED_KEY) !== null });
  // Party mode is written down in the settings
  const found = [...new Set([...usePartyStore.getState().found, ...SHELF.map((s) => s.id).filter((id) => id !== "party")])];
  saveFound(found);
  usePartyStore.setState({ found });
  applyPrefs({ partyFound: true });
}

/** What was really found, for a backup. Party mode is written down in the settings. */
export function reallyFound(): Surprise[] {
  const own = readOwn();
  const party = own ? own.party : useAppStore.getState().partyFound;
  const found = (own?.found ?? savedFound()).filter((id) => id !== "party");
  return party ? [...found, "party"] : found;
}

/** Adds what a backup says was found. */
export function restoreFound(theirs: readonly Surprise[], reached: number) {
  const party = theirs.includes("party");
  const add = (found: readonly Surprise[]) => [...new Set([...found, ...theirs])].filter((id) => id !== "party");
  const own = readOwn();
  if (own) saveOwn({ ...own, found: add(own.found), party: own.party || party });
  const { found, reached: before, setReached } = usePartyStore.getState();
  const both = add(found);
  usePartyStore.setState({ found: both });
  saveFound(both);
  if (reached > before) setReached(reached);
  if (party && !useAppStore.getState().partyFound) useAppStore.getState().applyPrefs({ partyFound: true });
}

/** Whether there was anything to lock. */
export function lockAgain(): boolean {
  const own = readOwn();
  if (!own) return false;
  saveFound(own.found);
  if (!own.celebrated) localStorage.removeItem(CELEBRATED_KEY);
  localStorage.removeItem(OWN_KEY);
  usePartyStore.setState({ found: own.found });
  useAppStore.getState().applyPrefs(own.party ? { partyFound: true } : { partyFound: false, partyMode: false });
  return true;
}
