import { create } from "zustand";

export interface Message {
  id: number;
  text: string;
  error: boolean;
  /** Takes back what the message is about. */
  undo?: () => void;
  /** What it's about, so that something newer can take it away. */
  about?: string;
}

/** Undoing Up next takes back its last change, so the message has to go once there's a newer one. */
export const QUEUE_MESSAGE = "queue";

interface MessageStore {
  /** Only the newest one shows. */
  message: Message | null;
  /** Says what just happened, for a few seconds. */
  show: (text: string, options?: Pick<Message, "undo" | "about">) => void;
  showError: (text: string) => void;
  /** Hides the message, or only one that's about something. */
  dismiss: (about?: string) => void;
}

let nextId = 1;

export const useMessageStore = create<MessageStore>((set, get) => ({
  message: null,
  show: (text, options) => set({ message: { id: nextId++, text, error: false, ...options } }),
  // The same error again only stays longer, so screen readers don't repeat it
  showError: (text) => {
    const { message } = get();
    set({ message: message?.error && message.text === text ? { ...message } : { id: nextId++, text, error: true } });
  },
  dismiss: (about) => {
    if (about === undefined || get().message?.about === about) set({ message: null });
  },
}));

const songs = (n: number) => `${n.toLocaleString()} ${n === 1 ? "song" : "songs"}`;

/** Names a single song and counts several. */
export const nameSongs = (tracks: { title: string }[]) => (tracks.length === 1 ? `“${tracks[0].title}”` : songs(tracks.length));
