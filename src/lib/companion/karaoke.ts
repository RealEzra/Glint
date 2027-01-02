import { createRoom } from "@/lib/companion/room";
import type { KaraokeAction, KaraokeView } from "@/lib/karaoke/night";

const room = createRoom<KaraokeAction, KaraokeView>({
  path: "/api/karaoke",
  command: "ask_karaoke",
  demo: async (screen, action) => (await import("@/lib/demo/demoPhone")).answerKaraokeInDemo(screen, action),
  moment: ({ phase, now }) => `${phase} ${now?.id}`,
});
export const useKaraokeStore = room.useStore;
export const followKaraoke = room.follow;
