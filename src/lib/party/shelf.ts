/**
 * The small surprises that have a place on the shelf in Settings. `hint` helps to find one without saying what it is, and
 * `met` is for people who know it already.
 */
export const SHELF = [
  { id: "luna", name: "Luna", met: "Call her over", hint: "Type “pet” into search, and see who comes." },
  { id: "bunnies", name: "Quinn and Chunky", met: "Call them over", hint: "Two best friends. Type “pet” into search once more." },
  { id: "snow", name: "Snow", met: "In December, and with songs about it", hint: "The Ambient player, in the last month of the year." },
  { id: "rain", name: "Rain", met: "With songs about it", hint: "Some songs bring their own weather." },
  { id: "newyear", name: "New Year", met: "At midnight, and all of January 1", hint: "The Ambient player, on the right night of the year." },
  { id: "star", name: "A shooting star", met: "Late at night, with some luck", hint: "For people who still listen deep in the night." },
  { id: "disco", name: "Disco ball", met: "Comes down for about 120 BPM", hint: "A steady beat, and some luck." },
  { id: "dust", name: "Dust", met: "On songs you left alone for a year", hint: "Play something you forgot about long ago." },
  { id: "award", name: "A metal record", met: "Gold after 50 plays, platinum after 100", hint: "Play one song again, and again, and again." },
  { id: "note", name: "A quiet line", met: "When there's something to say about a song", hint: "Some songs have a story with you." },
  { id: "groove", name: "The last groove", met: "Where the needle stays for a moment", hint: "Let a record play to its very end." },
  { id: "milestone", name: "A round number", met: "Thanks for listening here", hint: "Just keep listening." },
  { id: "smile", name: "A happy equalizer", met: "Bass and treble up, the middle down", hint: "The equalizer in the Studio can be cheered up." },
  { id: "side-b", name: "Side B", met: "Says what's up next", hint: "The tape in the Studio has a back." },
  { id: "hidden", name: "A hidden track", met: "A few minutes after the last song", hint: "Old CDs sometimes went on after the last song. Leave the Ambient player open." },
  { id: "silence", name: "4′33″", met: "Everything holds still for it", hint: "John Cage wrote a piece in which nobody plays." },
  { id: "rider", name: "Luna takes a ride", met: "On the Vinyl Card, when she's here", hint: "Someone with four paws likes the Vinyl Card layout." },
  { id: "deckmates", name: "A deck for each", met: "On Two decks, one on each record", hint: "Two records next to each other are just right for two friends." },
  { id: "knock", name: "Two bits", met: "Comes back when you knock on the drums", hint: "There's a knock that nobody can leave unfinished. Try its first five taps on a drum in the Studio." },
  { id: "crate", name: "The cat in the crate", met: "Sleeps between two records, now and then", hint: "Crate digging turns up more than records." },
  { id: "earphones", name: "One pair of earphones", met: "In a Jam for two, after a while", hint: "Stay in a Jam for a while, with just one friend." },
  { id: "constellation", name: "Your own constellation", met: "Draw a closed loop on the Music map", hint: "On the Music map, end where you began." },
  { id: "worn", name: "A loved tape", met: "Mixtapes wear in with every time", hint: "Play the same mixtape to its end, over and over." },
  { id: "side-c", name: "Side C", met: "On a full mixtape, at the third turn", hint: "Fill a mixtape to the brim, play it, and turn it over more often than makes sense." },
  { id: "ribbon", name: "A ribbon", met: "On a mixtape, on the day that's on its label", hint: "Make a mixtape for someone, and come back in a year." },
  { id: "ears", name: "Ears up", met: "When it's suddenly very loud", hint: "Two of your visitors have sharp ears. Don't scare them too often." },
  { id: "moon", name: "Full moon", met: "On three nights a month", hint: "One of your visitors is named after this. Look for it at night." },
  { id: "lastcall", name: "Last call", met: "Between two and four, with one song left", hint: "The night is long, and the queue nearly over. Stay until the bars close." },
  { id: "rainbow", name: "A rainbow", met: "When the rain is over", hint: "What comes after a song about rain?" },
  { id: "halloween", name: "Lights out", met: "On the evening of October 31", hint: "The Ambient player, on the spookiest evening of the year." },
  { id: "birthday", name: "A candle", met: "Each year on the day you began", hint: "Glint remembers the day of your first song." },
  { id: "speed", name: "Wrong speed", met: "Push the label of a record", hint: "Records come in 33 and 45. Try the middle of one." },
  { id: "morning", name: "Sunrise", met: "For nights without sleep", hint: "Keep listening from before midnight until it gets light." },
  { id: "streak", name: "A warm spot", met: "On the song of the day, after seven in a row", hint: "There's one song to guess each day. Don't miss one for a whole week." },
  { id: "typing", name: "Two who type along", met: "After twenty lines without a wrong key", hint: "Type along with a song, and get every single key right for a long while." },
  { id: "party", name: "Party mode", met: "Has its own switch above", hint: "What's a night of dancing called? Tell search." },
] as const satisfies readonly { id: string; name: string; met: string; hint: string }[];

export type Surprise = (typeof SHELF)[number]["id"];

/** The equalizer in the Studio and the effects on records aren't on phones. */
const NOT_ON_PHONES: readonly Surprise[] = ["smile", "speed", "deckmates", "knock"];
/** What is nothing but motion doesn't come where things hold still. */
const ONLY_MOTION: readonly Surprise[] = ["snow", "rain", "star", "disco", "rainbow", "halloween"];

/** What this device can't show. */
export interface Limits {
  onPhone: boolean;
  /** Less motion is asked for, by the system or in Glint. */
  still: boolean;
}

export const canFind = (id: Surprise, { onPhone, still }: Limits) =>
  !(onPhone && NOT_ON_PHONES.includes(id)) && !(still && ONLY_MOTION.includes(id));

/** Whether someone met every surprise there is on this device. */
export const isShelfFull = (found: readonly Surprise[], limits: Limits) => SHELF.every((s) => found.includes(s.id) || !canFind(s.id, limits));

const isSurprise = (id: unknown): id is Surprise => SHELF.some((s) => s.id === id);

/**
 * What was found, from what was saved. Before there was a shelf nobody wrote it down, so then it's only what's known
 * anyway: whoever reached a milestone had a card about it.
 */
export function readFound(saved: string | null, reached: number): Surprise[] {
  if (saved === null) return reached > 0 ? ["milestone"] : [];
  try {
    const list: unknown = JSON.parse(saved);
    return Array.isArray(list) ? [...new Set(list.filter(isSurprise))] : [];
  } catch {
    return [];
  }
}

/** What stands on the shelf, first what was found, in that order, and then the rest. Empty until something was found. */
export function shelfOf(found: readonly Surprise[]): { item: (typeof SHELF)[number]; isFound: boolean }[] {
  if (found.length === 0) return [];
  return [
    ...found.map((id) => ({ item: SHELF.find((s) => s.id === id)!, isFound: true })),
    ...SHELF.filter((s) => !found.includes(s.id)).map((item) => ({ item, isFound: false })),
  ];
}
