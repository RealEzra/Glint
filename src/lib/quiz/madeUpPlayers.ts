/** Friends with phones of their own, so there's someone to play with in the demo and the dev tools. */
import { MOST_PLAYERS, QUESTION_MS } from "@/lib/quiz/party";
import { answerQuiz, type QuizAnswer, quizHint } from "@/lib/quiz/partyGame";

const FRIENDS = [{ name: "Mia", joinsAfter: 1500, knows: 0.75 }, { name: "Theo", joinsAfter: 3200, knows: 0.5 }];
const MORE = ["Juno", "Ravi", "Noor", "Sam"];
/** When each of them answers, and what. New for each question. */
let plans: { question: string; since: number; answers: { after: number; choice: number }[] } | null = null;

/** They join a while after the game was opened, and answer in time. Call it often. */
export async function friendsPlay(view: QuizAnswer, openedAt: number) {
  if (!view.on) return;
  // Asking is what says that someone's phone is still there
  for (const name of MORE) if (view.players.some((p) => p.name === name)) await answerQuiz({ player: name, screen: false, action: null });
  for (const { name, joinsAfter } of FRIENDS) {
    if (view.players.some((p) => p.name === name)) await answerQuiz({ player: name, screen: false, action: null });
    else if (view.phase === "lobby" && Date.now() - openedAt > joinsAfter) await answerQuiz({ player: name, screen: false, action: { type: "join", name } }).catch(() => {});
  }
  if (view.phase !== "question") return;
  const friends = [...FRIENDS, ...MORE.filter((name) => view.players.some((p) => p.name === name)).map((name) => ({ name, knows: 0.6 }))];
  const question = `${view.id} ${view.round}`;
  if (plans?.question !== question || plans.answers.length !== friends.length) {
    const right = quizHint() ?? 0;
    const answers = friends.map(({ knows }) => ({
      after: QUESTION_MS * (0.2 + Math.random() * 0.5),
      choice: Math.random() < knows ? right : Math.floor(Math.random() * view.choices.length),
    }));
    plans = { question, since: Date.now(), answers };
  }
  for (const [i, { after, choice }] of plans.answers.entries()) {
    if (Date.now() - plans.since > after) await answerQuiz({ player: friends[i].name, screen: false, action: { type: "answer", round: view.round, choice } });
  }
}

const look = () => answerQuiz({ player: null, screen: false, action: null });

/** One more than the two that come by themselves. False when the game is full or there's none. */
export async function oneMoreJoins(): Promise<boolean> {
  const view = await look();
  const name = view.on && view.players.length < MOST_PLAYERS && MORE.find((n) => !view.players.some((p) => p.name === n));
  if (!name) return false;
  await answerQuiz({ player: name, screen: false, action: { type: "join", name } });
  return true;
}

/** All of them at once, and not when they'd feel like it. False when nothing is asked right now. */
export async function everyoneAnswers(right: boolean): Promise<boolean> {
  const view = await look();
  const hint = quizHint();
  if (!view.on || view.phase !== "question" || hint === null) return false;
  const choice = right ? hint : (hint + 1) % view.choices.length;
  for (const { name } of [...FRIENDS, ...MORE.map((name) => ({ name }))]) await answerQuiz({ player: name, screen: false, action: { type: "answer", round: view.round, choice } });
  return true;
}
