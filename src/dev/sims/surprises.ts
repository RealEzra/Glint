import { ambient, hurrySunrise, lend, openStudio, page, until } from "@/dev/sims/show";
import { ensureSong, playMadeUp } from "@/dev/sims/song";
import type { Sim } from "@/dev/sims/types";
import { moveCalendar } from "@/lib/clock";
import { beginSimulation, endSimulation } from "@/lib/dev/simulating";
import type { LocalTrack } from "@/lib/local/types";
import { AT_45 } from "@/lib/party/eggs";
import { lockAgain, unlockAll, usePartyStore } from "@/lib/party/partyStore";
import { SHELF, type Surprise } from "@/lib/party/shelf";
import { summon } from "@/lib/party/summon";
import { type AppPrefs, useAppStore } from "@/store/appStore";
import { useEffectsStore } from "@/store/effectsStore";
import { usePlayerStore } from "@/store/playerStore";
import type { Mixtape } from "@/lib/tape/mixtape";
import { type AskedWindow, useWindowStore } from "@/store/windowStore";

const app = useAppStore.getState;
const party = usePartyStore.getState;
const song = () => usePlayerStore.getState().track?.id ?? "";

/** Pages and the Ambient player need a moment to open. */
const settle = (ms = 900) => new Promise((done) => setTimeout(done, ms));

async function summoned(id: Surprise) {
  await settle();
  if (!summon(id)) throw new Error("It didn't come. Small surprises have no place on the page that's open now.");
}

/** Gives back what ends it. */
type Show = () => (() => void) | Promise<() => void>;

/** Makes sure that what was opened is also closed when the rest doesn't work. */
async function thenSummon(id: Surprise, back: () => void): Promise<() => void> {
  try {
    await summoned(id);
    return back;
  } catch (problem) {
    back();
    throw problem;
  }
}

const pets = (who: "luna" | "bunnies"): Show => () => {
  app().setAmbientOpen(false);
  party().callPets(who);
  return () => party().sendPetsAway();
};

const madeUp = (title: string, artist = "The Weathermen"): Show => () => {
  playMadeUp({ title, artist });
  return ambient();
};

const onDay = (month: number, day: number, hour: number, minute = 0, second = 0): Show => () => {
  ensureSong();
  const back = ambient();
  moveCalendar(new Date(new Date().getFullYear(), month - 1, day, hour, minute, second));
  return () => {
    moveCalendar(null);
    back();
  };
};

const arrives = (id: Surprise, patch?: Partial<AppPrefs>): Show => () => {
  ensureSong();
  return thenSummon(id, ambient(patch));
};

/** In a window of For you, which only opens when there's something in it. */
const inForYou = (id: Surprise, window: AskedWindow, shows: string, empty: string): Show => async () => {
  ensureSong();
  const back = () => page({ type: "home" });
  page({ type: "foryou" });
  await settle();
  useWindowStore.getState().ask(window);
  if (await until(() => document.querySelector(shows), 2500)) return thenSummon(id, back);
  back();
  throw new Error(empty);
};

/** A mixtape that's only there for as long as this runs. */
const madeUpTape = (more: Partial<Mixtape>): Show => async () => {
  const { newTape } = await import("@/lib/tape/mixtape");
  const { useTapeStore } = await import("@/store/tapeStore");
  const tape = { ...newTape(2, "glint-made-up"), ...more };
  const back = () => void useTapeStore.getState().remove(tape.id);
  back();
  useTapeStore.setState((s) => ({ tapes: [tape, ...s.tapes] }));
  page({ type: "foryou" });
  await settle();
  document.getElementById("fy-tapes")?.scrollIntoView({ block: "start" });
  return back;
};

/** Every surprise of the shelf has to be here, or this doesn't compile. */
const SHOW: Record<Surprise, Show> = {
  luna: pets("luna"),
  bunnies: pets("bunnies"),
  snow: onDay(12, 12, 16),
  rain: madeUp("Rain on the Roof"),
  newyear: onDay(12, 31, 23, 59, 47),
  star: arrives("star"),
  disco: async () => {
    ensureSong();
    const { useAudioVisualizerStore } = await import("@/lib/audio/systemAudioVisualizer");
    const was = useAudioVisualizerStore.getState().active;
    // It only hangs where Glint listens to the music
    if (!was) useAudioVisualizerStore.setState({ active: true });
    const back = ambient({ ambientMotion: true });
    return thenSummon("disco", () => {
      back();
      if (!was) useAudioVisualizerStore.setState({ active: false });
    });
  },
  dust: async () => {
    ensureSong();
    const back = ambient();
    await settle(300);
    party().setDusty(song());
    return () => {
      party().setDusty(null);
      back();
    };
  },
  award: async () => {
    ensureSong();
    const back = ambient({ widgetLayout: "vinyl-card" });
    await settle(300);
    party().setAward({ metal: "gold", plays: 50, song: song() });
    return () => {
      party().setAward(null);
      back();
    };
  },
  note: async () => {
    ensureSong();
    const back = ambient();
    await settle(300);
    party().setNote({ song: song(), text: "You first heard this one a year ago today" });
    return () => {
      party().setNote(null);
      back();
    };
  },
  groove: () => {
    playMadeUp({ durationMs: 60_000, positionMs: 56_000, stops: true });
    return ambient({ widgetLayout: "vinyl-card" });
  },
  milestone: async () => {
    const { dismissMilestone, summonMilestone } = await import("@/components/party/MilestoneCard");
    app().setAmbientOpen(false);
    summonMilestone(1000, () => endSimulation("surprise"));
    return dismissMilestone;
  },
  smile: () => {
    const back = lend({ equalizerOn: true, equalizerGains: [10, 8, 4, 0, -4, -6, -4, 1, 6, 10] });
    const close = openStudio("spectrum");
    return () => {
      close();
      back();
    };
  },
  "side-b": () => {
    ensureSong();
    return thenSummon("side-b", openStudio("tape"));
  },
  // It only comes when the last song is over
  hidden: async () => {
    playMadeUp({ durationMs: 60_000, positionMs: 59_500, stops: true });
    const back = ambient();
    await settle(1200);
    return thenSummon("hidden", back);
  },
  silence: madeUp("4′33″", "John Cage"),
  knock: () => {
    ensureSong();
    return thenSummon("knock", openStudio("keys"));
  },
  deckmates: async () => {
    ensureSong();
    page({ type: "decks" });
    await until(() => document.querySelector(".deck-record"));
    return thenSummon("deckmates", () => void summon("deckmates"));
  },
  rider: () => {
    ensureSong();
    const back = ambient({ widgetLayout: "vinyl-card" });
    party().callPets("luna");
    return () => {
      party().sendPetsAway();
      back();
    };
  },
  crate: inForYou("crate", "crate", ".fy-crate", "The crate is empty. It needs whole albums that were never played."),
  constellation: inForYou("constellation", "map", ".fy-sky", "The map is empty. It needs songs whose tempo is known."),
  earphones: () => {
    app().setAmbientOpen(false);
    return thenSummon("earphones", () => {
      usePartyStore.setState({ sharing: false });
      // They put them away and go by themselves, but not while they nap
      window.setTimeout(() => !party().sharing && party().sendPetsAway("bunnies"), 2200);
    });
  },
  worn: madeUpTape({ label: "Summer in the car", heard: 90 }),
  // Nothing really plays, so nobody's queue is replaced
  "side-c": async () => {
    const back = await madeUpTape({ label: "Full to the brim" })();
    const { useTapeStore } = await import("@/store/tapeStore");
    const extra = { path: "made up", title: "One more song", artist: "Someone", album: "", durationMs: 200_000 } as LocalTrack;
    useTapeStore.setState({ deck: { id: "glint-made-up", side: 1, waiting: false, extra } });
    return () => {
      useTapeStore.getState().eject();
      back();
    };
  },
  ribbon: () => {
    const now = new Date();
    return madeUpTape({ label: "For someone special", createdAt: new Date(now.getFullYear() - 1, now.getMonth(), now.getDate(), 12).getTime(), sides: [[{ path: "made up", title: "A song", artist: "Someone", album: "", durationMs: 200_000 }], []] })();
  },
  ears: () => {
    app().setAmbientOpen(false);
    party().callPets("everyone");
    return thenSummon("ears", () => party().sendPetsAway());
  },
  moon: arrives("moon"),
  lastcall: arrives("lastcall"),
  rainbow: arrives("rainbow"),
  halloween: arrives("halloween"),
  birthday: arrives("birthday"),
  speed: () => {
    ensureSong();
    const { effects, setEffects } = useEffectsStore.getState();
    const { tempo, pitchFollowsSpeed } = effects;
    setEffects({ tempo: AT_45, pitchFollowsSpeed: true });
    const back = ambient({ widgetLayout: "vinyl-card" });
    return () => {
      setEffects({ tempo, pitchFollowsSpeed });
      back();
    };
  },
  morning: async () => {
    const back = await arrives("morning")();
    await settle(100);
    hurrySunrise();
    return back;
  },
  streak: () => {
    app().setAmbientOpen(false);
    app().navigate({ type: "foryou" });
    // Once more sends them away
    return thenSummon("streak", () => void summon("streak"));
  },
  typing: async () => {
    ensureSong();
    page({ type: "lyrics" });
    await settle();
    useWindowStore.getState().ask("type");
    await until(() => document.querySelector(".type-bunnies"));
    return thenSummon("typing", () => void summon("typing"));
  },
  party: () => {
    app().setAmbientOpen(false);
    return lend({ partyMode: true });
  },
};

function needSurprises() {
  if (!app().surprises) throw new Error("Small surprises are off. Turn them on in Settings, under Appearance.");
}

const group = "Small surprises" as const;
export const SURPRISE_SIMS: Sim[] = [
  {
    id: "surprise-unlock", group, name: "Unlock them all", about: "Fills the shelf in Settings. What you really found is kept.",
    run: () => {
      needSurprises();
      unlockAll();
    },
  },
  {
    id: "surprise-lock", group, name: "Lock them again", about: "Back to what you really found.",
    run: () => {
      if (!lockAgain()) throw new Error("Nothing was unlocked.");
    },
  },
  ...SHELF.map(({ id, name, met }): Sim => ({
    id: `surprise-${id}`, group, name, about: met,
    run: async () => {
      needSurprises();
      let end: (() => void) | null = null;
      let over = false;
      // First, so nothing it does can count as found
      beginSimulation({ id: "surprise", name, stop: () => { over = true; end?.(); } });
      try {
        end = await SHOW[id]();
      } catch (problem) {
        endSimulation("surprise");
        throw problem;
      }
      // Something else was started while it was on its way
      if (over) end();
    },
  })),
  {
    id: "surprise-reset", group, name: "Empty the shelf", about: "Every surprise can be found again.", changesData: true,
    run: () => {
      for (const key of ["glint_found_v1", "glint_milestone_v1", "glint_full_shelf_v1", "glint_candle_v1", "glint_found_own_v1"]) localStorage.removeItem(key);
      localStorage.setItem("glint_found_v1", "[]");
      usePartyStore.setState({ found: [], reached: 0, pets: [], petted: null });
      app().applyPrefs({ partyMode: false, partyFound: false });
    },
  },
];
