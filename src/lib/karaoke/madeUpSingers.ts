/** Friends with phones of their own, so karaoke night isn't a party of one in the demo and the dev tools. */
import type { ChosenSong, KaraokeAction } from "@/lib/karaoke/night";
import { answerKaraoke, type KaraokeAnswer } from "@/lib/karaoke/nightGame";
import type { LocalTrack } from "@/lib/local/types";
import { demoWords } from "@/lib/lyrics/timedWords";
import { linesOf } from "@/lib/lyrics/wordStore";

const FRIENDS = [{ name: "Mia", joinsAfter: 1500, key: 2 }, { name: "Theo", joinsAfter: 3200, key: -3 }];
/** They only choose songs whose words are here already, so nobody is asked for them. */
const knows = (track: LocalTrack) => Boolean(demoWords(track)?.syncedLines.length || linesOf(track));

let busy = false;

/** They join, each choose a song that has words, and clap for the others. Call it often. */
export async function friendsSing(view: KaraokeAnswer, openedAt: number, songs: () => ChosenSong[]) {
  if (!view.on || busy) return;
  busy = true;
  try {
    for (const { name, joinsAfter, key } of FRIENDS) {
      const at = view.singers.findIndex((s) => s.name === name);
      const ask = (action: KaraokeAction, song?: ChosenSong) => answerKaraoke({ player: name, screen: false, action }, () => song!);
      if (at < 0) {
        if (Date.now() - openedAt < joinsAfter) continue;
        await ask({ type: "join", name });
        // The first may be someone else's already
        for (const song of songs().filter((s) => knows(s.track)).slice(0, 4)) {
          if (await ask({ type: "sing", song: "", key }, song).then(() => true, () => false)) break;
        }
      } else if (view.phase === "applause" && view.now?.singer !== at && Math.random() < 0.7) {
        await ask({ type: "clap", times: 1 + Math.floor(Math.random() * 3) });
      }
    }
  } finally {
    busy = false;
  }
}
