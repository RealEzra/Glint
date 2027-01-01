import { useAppStore } from "@/store/appStore";
import { useMessageStore } from "@/store/messageStore";

/** For the secret ways in and out of party mode. Settings has a normal switch once it was found. */
export function toggleParty() {
  const { partyMode, partyFound, setPartyMode } = useAppStore.getState();
  setPartyMode(!partyMode);
  const text = partyMode
    ? "The party's over. Your colors are back."
    : partyFound
      ? "Party mode is on."
      : "You found party mode! It's also in Settings, under Appearance, from now on.";
  useMessageStore.getState().show(text, { undo: () => setPartyMode(partyMode), about: "party" });
}
