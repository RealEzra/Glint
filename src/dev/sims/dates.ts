import { ambient, hurrySunrise, page, say } from "@/dev/sims/show";
import { ensureSong } from "@/dev/sims/song";
import type { Sim } from "@/dev/sims/types";
import { moveCalendar } from "@/lib/clock";
import { beginSimulation, simulations } from "@/lib/dev/simulating";
import { summon } from "@/lib/party/summon";
import type { Surprise } from "@/lib/party/shelf";
import { useAppStore } from "@/store/appStore";
import { reloadDaily } from "@/store/dailyStore";
import { useExtrasStore } from "@/store/extrasStore";

/** `show` opens where that day can be seen, and gives back what closes it. */
export function goTo(name: string, to: Date, show?: () => (() => void) | void) {
  let back: (() => void) | void;
  beginSimulation({
    id: "date", name,
    stop: () => {
      moveCalendar(null);
      // What was answered on a made-up day is forgotten
      reloadDaily();
      back?.();
    },
  });
  moveCalendar(to);
  back = show?.();
}

const home = () => page({ type: "home" });
/** What falls, counts down or goes dark only does so there, and next to a song. */
const inAmbient = () => {
  ensureSong();
  return ambient();
};

/** Without a history there's no such day, but there's still the candle. */
async function celebrate() {
  if (firstSong()) return goTo("Birthday", birthday(), inAmbient);
  await goToSurprise("Birthday", new Date(), "birthday");
}

/** These days bring something only after a wait, by luck or after a night of music. Here it comes right away. */
async function goToSurprise(name: string, to: Date, id: Surprise) {
  const { surprises, animationPreset, followSystemMotion } = useAppStore.getState();
  if (!surprises) throw new Error("Small surprises are off. Turn them on in Settings, under Appearance.");
  const still = animationPreset === "minimal" || (followSystemMotion && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  if (still && (id === "halloween" || id === "star")) throw new Error("This one moves, and animations are set to minimal or reduced. Change that in Settings or in your system first.");
  goTo(name, to, inAmbient);
  const mine = simulations().find((s) => s.id === "date");
  // The Ambient player needs a moment to open
  await new Promise((done) => setTimeout(done, 900));
  // Something else was started or it was stopped meanwhile
  if (!mine || !simulations().includes(mine)) return;
  if (!summon(id)) throw new Error("It didn't come. Small surprises have no place on the page that's open now.");
  await new Promise((done) => setTimeout(done, 100));
  if (id === "morning") hurrySunrise();
}

const firstSong = () => useExtrasStore.getState().listeningHistory.find((p) => p.importId === undefined);

/** This year at that moment. Months count from 1, as people do. */
const on = (month: number, day: number, hour: number, minute = 0, second = 0) => new Date(new Date().getFullYear(), month - 1, day, hour, minute, second);
function today(hour: number, minute = 0, second = 0) {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute, second);
}

/** Today, but not on January 1, when Home says "Happy New Year" all day. */
export function lateAtNight(now: Date): Date {
  const newYear = now.getMonth() === 0 && now.getDate() === 1;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + (newYear ? 1 : 0), 2, 30);
}

/** The next time that it's the day of the first song. */
export function birthday(): Date {
  const first = firstSong();
  if (!first) throw new Error("Glint's birthday is the day of the first song, and there's no history yet.");
  const began = new Date(first.playedAt);
  const now = new Date();
  // The first birthday is a year after it began
  const year = Math.max(now.getFullYear(), began.getFullYear() + 1);
  return new Date(year, began.getMonth(), began.getDate(), 15);
}

const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

const group = "Date and time" as const;
export const DATE_SIMS: Sim[] = [
  { id: "date-midnight", group, name: "10 seconds to midnight", about: "For you gets a new day, such as another song of the day.", run: () => goTo("Almost midnight", today(23, 59, 50), () => page({ type: "foryou" })) },
  { id: "date-newyear", group, name: "New Year's Eve, 20 seconds left", about: "The countdown is in the Ambient player.", run: () => goTo("New Year's Eve", on(12, 31, 23, 59, 40), inAmbient) },
  { id: "date-january", group, name: "January 1", run: () => goTo("January 1", on(1, 1, 12), home) },
  { id: "date-halloween", group, name: "Halloween evening", about: "The lights go out in the Ambient player right away. Otherwise it takes 12 seconds.", run: () => goToSurprise("Halloween", on(10, 31, 20), "halloween") },
  { id: "date-december", group, name: "December", run: () => goTo("December", on(12, 12, 16), inAmbient) },
  { id: "date-birthday", group, name: "Glint's birthday", about: "The day of the first song in your history.", run: celebrate },
  { id: "date-night", group, name: "Late at night", about: "A shooting star in the Ambient player, and another greeting on Home.",
    run: async () => {
      await goToSurprise("Late at night", lateAtNight(new Date()), "star");
      say("Stars fall now and then while it's late. Close the Ambient player to see the greeting on Home.");
    }  },
  { id: "date-sunrise", group, name: "Sunrise", about: "Comes after listening all night. It takes 20 seconds here, not 12 minutes.", run: () => goToSurprise("Sunrise", today(6, 15), "morning") },
  {
    id: "date-own", group, name: "Another moment", input: { type: "datetime-local", value: local(new Date()), label: "Day and time" },
    run: (value) => {
      const to = new Date(value);
      if (Number.isNaN(to.getTime())) throw new Error("Choose a day and a time first.");
      goTo(to.toLocaleString([], { dateStyle: "medium", timeStyle: "short" }), to);
    },
  },
];
