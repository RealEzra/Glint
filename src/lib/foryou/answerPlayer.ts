import { SnippetPlayer, type SnippetState } from "@/lib/foryou/snippetPlayer";
import type { LocalTrack } from "@/lib/local/types";

export interface AnswerLine {
  track: LocalTrack;
  startMs: number;
  lengthMs: number;
}

type Player = Pick<SnippetPlayer, "openAt" | "play" | "stop" | "close">;

/** Plays lines of different songs right after each other. The next song opens while this one plays, so there's no gap. */
export class AnswerPlayer {
  private decks: { player: Player; state: SnippetState; index: number }[];
  private lines: AnswerLine[] = [];
  private index = -1;

  /** `onLine` hears which line plays, and -1 when it's over. `onFail` hears of a song that can't be opened. */
  constructor(private onLine: (index: number) => void, private onFail: (index: number) => void, make = (onChange: (state: SnippetState) => void): Player => new SnippetPlayer(onChange)) {
    this.decks = [0, 1].map((n) => {
      const deck = { player: make((state) => this.changed(n, state)), state: "loading" as SnippetState, index: -1 };
      return deck;
    });
  }

  play(lines: AnswerLine[]) {
    this.stop();
    this.lines = lines;
    this.go(0);
  }

  stop() {
    const was = this.index;
    this.index = -1;
    for (const deck of this.decks) {
      deck.index = -1;
      deck.player.stop();
    }
    if (was >= 0) this.onLine(-1);
  }

  close() {
    this.index = -1;
    for (const { player } of this.decks) player.close();
  }

  private ready(index: number) {
    const deck = this.decks[index % 2];
    if (index >= this.lines.length || deck.index === index) return deck;
    deck.index = index;
    deck.player.openAt(this.lines[index].track, this.lines[index].startMs / 1000);
    return deck;
  }

  private go(index: number) {
    if (index >= this.lines.length) return this.stop();
    this.index = index;
    this.onLine(index);
    const deck = this.ready(index);
    if (deck.state === "failed") return this.changed(index % 2, "failed");
    deck.player.play(this.lines[index].lengthMs / 1000);
    this.ready(index + 1);
  }

  private changed(n: number, state: SnippetState) {
    const deck = this.decks[n];
    const before = deck.state;
    deck.state = state;
    if (this.index < 0 || deck.index !== this.index) return;
    if (state === "failed") this.onFail(this.index);
    if (state === "failed" || (state === "ready" && before === "playing")) this.go(this.index + 1);
  }
}
