/** Answers to commands from chat. The server checked the key and makes the text safe to post. */
import type { RemoteRequest } from "@/lib/companion/protocol";
import type { LocalTrack } from "@/lib/local/types";
import { checkGuestSong, checkRequest, GUEST, lastRequestOf, nameSong, sayRequests, songKey, type SongRequest } from "@/lib/stream/requests";
import { useExtrasStore } from "@/store/extrasStore";
import { isJamOn, useJamStore } from "@/store/jamStore";
import { usePlayerStore } from "@/store/playerStore";
import { useStreamStore } from "@/store/streamStore";

type ChatRequest = Extract<RemoteRequest, { type: "stream" }>;

/** One at a time, so two requests at once can't both take the last place. */
let last: Promise<unknown> = Promise.resolve();

function inTurn<T>(run: () => Promise<T>): Promise<T> {
  const answer = last.then(run);
  last = answer.catch(() => {});
  return answer;
}

export const answerChat = (request: ChatRequest, library: { tracks: LocalTrack[]; loading: boolean }): Promise<string> =>
  inTurn(() => run(request, library));

const IN_JAM = "Songs can't be requested during a Jam. Try again later.";

/** Guests at a party share the list with requests from chat, so the host can see and remove their songs there. */
export const addForGuest = (track: LocalTrack, library: { tracks: LocalTrack[]; loading: boolean }): Promise<{ added: boolean; say: string }> =>
  inTurn(async () => {
    const { track: playing, localActive } = usePlayerStore.getState();
    const { rules, requests, add } = useStreamStore.getState();
    if (isJamOn(useJamStore.getState())) return { added: false, say: IN_JAM };
    const checked = checkGuestSong(track, { rules, requests, library, localActive, playing, history: useExtrasStore.getState().listeningHistory });
    if ("say" in checked) return { added: false, say: checked.say };
    const added = await add(GUEST, checked.track);
    if (added.state !== "asking") return { added: true, say: sayAdded(added) };
    return rules.on && rules.approve
      ? { added: true, say: `${nameSong(added.track)} was sent to the host to accept.` }
      : { added: false, say: "That song couldn't be added. Try again." };
  });

function sayAdded(added: SongRequest): string {
  const waiting = useStreamStore.getState().requests.filter((r) => r.state === "waiting");
  const place = waiting.findIndex((r) => r.id === added.id) + 1;
  return `Added ${nameSong(added.track)}. ${place > 1 ? `It's number ${place} of the requests.` : "It's up next."}`;
}

async function run({ command, user, text }: ChatRequest, library: { tracks: LocalTrack[]; loading: boolean }): Promise<string> {
  const player = usePlayerStore.getState();
  const { listeningHistory: history } = useExtrasStore.getState();
  const { rules, requests, add, remove } = useStreamStore.getState();
  const { track, isPlaying, localActive } = player;

  switch (command) {
    case "song": {
      if (!track || !isPlaying) return "Nothing is playing right now.";
      const by = requests.find((r) => r.state === "playing")?.user;
      return `Now playing: ${nameSong(track)}${by ? ` (requested by ${by})` : ""}`;
    }
    case "previous": {
      const now = track && songKey(track.title, track.artist);
      const before = [...history].reverse().find((p) => songKey(p.name, p.artist) !== now);
      return before ? `Last song: ${nameSong({ title: before.name, artist: before.artist })}` : "No song played before this one.";
    }
    case "next": {
      if (!localActive && player.soloistStatus !== "connected") return "Glint can't see what this player plays next.";
      return player.queue[0] ? `Next song: ${nameSong(player.queue[0])}` : "Nothing is up next.";
    }
    case "skip":
      if (!track) return "Nothing is playing right now.";
      await player.nextTrack();
      return `Skipped ${nameSong(track)}.`;
    case "requests":
      return rules.on ? sayRequests(requests) : "Song requests are off right now.";
    case "remove": {
      const mine = lastRequestOf(requests, user);
      if (!mine) return "You have no songs waiting.";
      remove(mine.id);
      return `Removed ${nameSong(mine.track)}.`;
    }
    case "request": {
      if (rules.on && isJamOn(useJamStore.getState())) return IN_JAM;
      const checked = checkRequest(user, text, { rules, requests, library, localActive, playing: track, history });
      if ("say" in checked) return checked.say;
      const added = await add(user, checked.track);
      if (added.state !== "asking") return sayAdded(added);
      return rules.approve ? `${nameSong(added.track)} was sent to the streamer to accept.` : "That song couldn't be added. Try again.";
    }
  }
}
