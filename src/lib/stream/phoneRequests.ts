/** Song requests on a paired phone, which the main window answers. The app asks only for phones that may approve them. */
import { NotFound } from "@/lib/companion/sharedLibrary";
import { isJamOn, useJamStore } from "@/store/jamStore";
import { usePlayerStore } from "@/store/playerStore";
import { useStreamStore } from "@/store/streamStore";

export interface PhoneRequest {
  id: string;
  user: string;
  title: string;
  artist: string;
  state: "asking" | "waiting" | "playing";
}

export interface PhoneRequests {
  items: PhoneRequest[];
  /** Why requests can't be accepted right now. */
  problem: string;
}

/** More than anyone reads on a phone. The ones to approve come first. */
const MOST = 50;

const problemNow = (): string =>
  isJamOn(useJamStore.getState())
    ? "Requests have to wait until the Jam on your computer is over."
    : usePlayerStore.getState().localActive
      ? ""
      : "Play something from Glint's library on your computer first.";

export function phoneRequests(): PhoneRequests {
  const { requests } = useStreamStore.getState();
  const shown = requests.map(({ id, user, track, state }): PhoneRequest => ({ id, user, title: track.title, artist: /^unknown artist$/i.test(track.artist) ? "" : track.artist, state }));
  const asking = shown.filter((r) => r.state === "asking");
  return { items: [...asking, ...shown.filter((r) => r.state !== "asking")].slice(0, MOST), problem: asking.length > 0 ? problemNow() : "" };
}

export async function answerPhoneRequest(id: string, accept: boolean): Promise<void> {
  const { requests, accept: approve, remove } = useStreamStore.getState();
  const request = requests.find((r) => r.id === id);
  if (!request) throw new NotFound("This request is gone already.");
  if (!accept) remove(id);
  else if (!(await approve(id))) throw new NotFound(problemNow() || "That song couldn't be added. Try again.");
}
