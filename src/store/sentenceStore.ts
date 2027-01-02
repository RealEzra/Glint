import { create } from "zustand";
import { toRef } from "@/lib/local/playlists";
import type { LocalTrack } from "@/lib/local/types";
import { mergeSentences, readSentences, type Sentence, type SentenceWord } from "@/lib/lyrics/sentences";

const KEY = "glint_sentences_v1";

function load(): Sentence[] {
  try {
    return readSentences(JSON.parse(localStorage.getItem(KEY) ?? "[]"));
  } catch {
    return [];
  }
}

interface SentenceStore {
  /** Newest first. */
  sentences: Sentence[];
  /** These throw when there's no room left to save. */
  add: (track: LocalTrack, words: SentenceWord[], onBeat: boolean) => Sentence;
  /** `others` are the song's sentences, where one may have to leave that pad. */
  putOnPad: (id: string, pad: number | null, others: Sentence[]) => void;
  /** Returns a way to take it back. */
  remove: (id: string) => () => void;
  /** Adds sentences from a backup. */
  restore: (saved: Sentence[]) => void;
}

export const useSentenceStore = create<SentenceStore>((set, get) => {
  const save = (sentences: Sentence[]) => {
    try {
      localStorage.setItem(KEY, JSON.stringify(sentences));
    } catch {
      throw new Error("There's no room left to save sentences. Remove some you don't need anymore.");
    }
    set({ sentences });
  };
  return {
    sentences: load(),
    add: (track, words, onBeat) => {
      const kept = words.map(({ text, space, start, end }) => ({ text, space, start, end }));
      const made: Sentence = { ...toRef(track), id: crypto.randomUUID(), words: kept, onBeat, pad: null, createdAt: Date.now() };
      save([made, ...get().sentences]);
      return made;
    },
    putOnPad: (id, pad, others) => {
      const leaves = new Set(others.filter((s) => s.pad === pad).map((s) => s.id));
      save(get().sentences.map((s) => (s.id === id ? { ...s, pad } : leaves.has(s.id) ? { ...s, pad: null } : s)));
    },
    remove: (id) => {
      const gone = get().sentences.filter((s) => s.id === id);
      save(get().sentences.filter((s) => s.id !== id));
      return () => save(mergeSentences(get().sentences, gone));
    },
    restore: (saved) => save(mergeSentences(get().sentences, saved)),
  };
});
