/** The phone in the demo asks the same page for the library, without a network in between. */
import { answer, openLibrary } from "@/hooks/useSharedLibrary";
import { answerPhoneRequest, phoneRequests } from "@/lib/stream/phoneRequests";
import type { HostAction, HostState } from "@/lib/companion/hostRemote";
import type { RemoteRequest } from "@/lib/companion/protocol";
import { QUESTION_MS, type QuizAction, QuizProblem } from "@/lib/quiz/party";
import { answerQuiz, type QuizAnswer, quizHint } from "@/lib/quiz/partyGame";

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

/** The demo's phone may approve requests and change the lights, like one that someone allowed that. */
export async function answerHost(action?: HostAction): Promise<HostState> {
  if (action?.type === "lights") lightsOn = action.on;
  else if (action) await answerPhoneRequest(action.id, action.accept);
  return { requests: phoneRequests(), lights: { on: lightsOn } };
}

/** Two friends with phones of their own, so there's someone to play with. */
const FRIENDS = [{ name: "Mia", joinsAfter: 1500, knows: 0.75 }, { name: "Theo", joinsAfter: 3200, knows: 0.5 }];
/** When each of them answers, and what. New for each question. */
let plans: { question: string; since: number; answers: { after: number; choice: number }[] } | null = null;
let openedAt = 0;

async function friendsPlay(view: QuizAnswer) {
  if (!view.on) return;
  for (const { name, joinsAfter } of FRIENDS) {
    if (view.players.some((p) => p.name === name)) await answerQuiz({ player: name, screen: false, action: null });
    else if (view.phase === "lobby" && Date.now() - openedAt > joinsAfter) await answerQuiz({ player: name, screen: false, action: { type: "join", name } }).catch(() => {});
  }
  if (view.phase !== "question") return;
  const question = `${view.id} ${view.round}`;
  if (plans?.question !== question) {
    const right = quizHint() ?? 0;
    const answers = FRIENDS.map(({ knows }) => ({
      after: QUESTION_MS * (0.2 + Math.random() * 0.5),
      choice: Math.random() < knows ? right : Math.floor(Math.random() * view.choices.length),
    }));
    plans = { question, since: Date.now(), answers };
  }
  for (const [i, { after, choice }] of plans.answers.entries()) {
    if (Date.now() - plans.since > after) await answerQuiz({ player: FRIENDS[i].name, screen: false, action: { type: "answer", round: view.round, choice } });
  }
}

/** The demo's TV and phone are the same page, so either of them keeps the game going. */
export async function answerQuizInDemo(screen: boolean, action: QuizAction | null): Promise<QuizAnswer> {
  if (action?.type === "open") openedAt = Date.now();
  try {
    const player = screen ? null : "you";
    await friendsPlay(await answerQuiz({ player, screen: true, action }));
    return await answerQuiz({ player, screen: true, action: null });
  } catch (e) {
    throw e instanceof QuizProblem ? e : new Error("Something went wrong.");
  }
}
