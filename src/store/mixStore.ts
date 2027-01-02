import { create } from "zustand";

/** Two records play together while their page is closed, so the player has to say so. */
export const useMixStore = create<{ away: boolean }>(() => ({ away: false }));
