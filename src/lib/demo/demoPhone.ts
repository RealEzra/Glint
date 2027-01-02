/** The phone in the demo asks the same page for the library, without a network in between. */
import { answer, openLibrary } from "@/hooks/useSharedLibrary";
import { answerPhoneRequest, phoneRequests } from "@/lib/stream/phoneRequests";
import type { HostAction, HostState, PadAction } from "@/lib/companion/hostRemote";
import type { PadAnswer, RemoteRequest } from "@/lib/companion/protocol";
import { friendsPlay } from "@/lib/quiz/madeUpPlayers";
import { type QuizAction, QuizProblem } from "@/lib/quiz/party";
import { answerQuiz, type QuizAnswer } from "@/lib/quiz/partyGame";

const library = openLibrary();
let lightsOn = true;
const COVER = "/api/cover?id=";

async function withCover<T extends { cover: string | null }>(item: T): Promise<T> {
  if (!item.cover?.startsWith(COVER)) return item;
  const found = (await answer(library, { type: "cover", id: item.cover.slice(COVER.length) })) as { cover: string | null };
  return { ...item, cover: found.cover };
}

export async function answerPhone(request: RemoteRequest): Promise<object> {
  const said = (await answer(library, request)) as { items?: { cover: string | null }[] };
  return said.items ? { ...said, items: await Promise.all(said.items.map(withCover)) } : said;
}

/** The demo's phone may approve requests, change the lights and play with the effects, like one that someone allowed that. */
export async function answerHost(action?: HostAction): Promise<HostState> {
  if (action?.type === "lights") lightsOn = action.on;
  else if (action) await answerPhoneRequest(action.id, action.accept);
  return { requests: phoneRequests(), lights: { on: lightsOn }, effects: true };
}

export const answerPad = (action: PadAction) => answer(library, action.type === "effects" ? { ...action, from: "demo" } : action) as Promise<PadAnswer>;

let openedAt = 0;

/** The demo's TV and phone are the same page, so either of them keeps the game going. */
export async function answerQuizInDemo(screen: boolean, action: QuizAction | null): Promise<QuizAnswer> {
  if (action?.type === "open") openedAt = Date.now();
  try {
    const player = screen ? null : "you";
    await friendsPlay(await answerQuiz({ player, screen: true, action }), openedAt);
    return await answerQuiz({ player, screen: true, action: null });
  } catch (e) {
    throw e instanceof QuizProblem ? e : new Error("Something went wrong.");
  }
}
