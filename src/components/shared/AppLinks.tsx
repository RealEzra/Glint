import { useEffect, useState } from "react";
import { Cassette } from "@/components/tape/Cassette";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { readAppLink } from "@/lib/appLink";
import { invoke, listen } from "@/lib/ipc";
import type { Mixtape } from "@/lib/tape/mixtape";
import { readTapeData } from "@/lib/tape/tapeLink";
import { useAppStore } from "@/store/appStore";
import { useJamStore } from "@/store/jamStore";
import { useMessageStore } from "@/store/messageStore";
import { useTapeStore } from "@/store/tapeStore";

/** Goes to a page that may be behind the Ambient player. */
function show(type: "jam" | "foryou") {
  const { setAmbientOpen, navigate } = useAppStore.getState();
  setAmbientOpen(false);
  navigate({ type });
}

/** Answers links that open Glint. Any website can have one, so nothing happens before someone says yes. */
export function AppLinks() {
  const [tape, setTape] = useState<Mixtape | null>(null);

  useEffect(() => {
    let gone = false;
    const look = async () => {
      const link = readAppLink(await invoke<string | null>("take_app_link").catch(() => null));
      if (!link || gone) return;
      const { showError } = useMessageStore.getState();
      if (link.to === "jam") {
        const { phase, code } = useJamStore.getState();
        const isHere = phase === "on" && code === link.code && link.account;
        if (phase !== "off" && !isHere) return showError("You're in a Jam already. Leave it first, then open the link again.");
        useJamStore.getState().invite(link.code, link.account);
        return show("jam");
      }
      try {
        const read = await readTapeData(link.data, Date.now(), crypto.randomUUID());
        if (!gone) setTape(read);
      } catch (err) {
        showError((err as Error).message);
      }
    };
    void look();
    const off = listen("app-link", () => void look());
    return () => {
      gone = true;
      void off.then((stop) => stop());
    };
  }, []);

  if (!tape) return null;
  const songs = tape.sides.flat().length;
  return (
    <ConfirmDialog
      title="Keep this mixtape?"
      description={`${tape.label ? `“${tape.label}”` : "It has no name"}, with ${songs} ${songs === 1 ? "song" : "songs"}. You hear it with your own copies of them.`}
      action="Keep it"
      onConfirm={() => {
        try {
          useTapeStore.getState().save(tape);
          show("foryou");
          useMessageStore.getState().show("The mixtape is on For you");
        } catch (err) {
          useMessageStore.getState().showError((err as Error).message);
        }
      }}
      onClose={() => setTape(null)}
    >
      <Cassette tape={tape} className="mx-auto w-full max-w-60" />
      {tape.note && <p className="text-center text-sm italic">“{tape.note}”</p>}
    </ConfirmDialog>
  );
}
