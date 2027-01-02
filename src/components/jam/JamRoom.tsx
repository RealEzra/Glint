import { useState } from "react";
import { Check, Link2, Lock, LogOut } from "lucide-react";
import { JamAux } from "@/components/jam/JamAux";
import { JamCode, ShowCodeButton } from "@/components/jam/JamCode";
import { JamDuel } from "@/components/jam/JamDuel";
import { JamKeepButton } from "@/components/jam/JamKeep";
import { JamNow } from "@/components/jam/JamNow";
import { JamOptions } from "@/components/jam/JamOptions";
import { JamPeople } from "@/components/jam/JamPeople";
import { JamPicker } from "@/components/jam/JamPicker";
import { JamQueue } from "@/components/jam/JamQueue";
import { OfferedServer } from "@/components/jam/JamServer";
import { useCopyLink } from "@/components/jam/useCopyLink";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { canAdd, isHost, useJamStore } from "@/store/jamStore";

function Invite() {
  const code = useJamStore((s) => s.code) ?? "";
  const locked = useJamStore((s) => s.settings.locked);
  const withServer = useJamStore((s) => s.shared !== null);
  const { copied, copy } = useCopyLink();
  return (
    <Card className="space-y-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xs text-muted-foreground">Code</h2>
          <div className="flex items-center gap-1">
            <p className="font-mono text-2xl font-bold tracking-wider"><JamCode code={code} /></p>
            <ShowCodeButton />
          </div>
        </div>
        <Button size="sm" onClick={() => void copy()}>{copied ? <><Check /> Copied</> : <><Link2 /> Copy link</>}</Button>
      </div>
      <p className="flex gap-1.5 text-xs text-muted-foreground">
        {locked && <Lock aria-hidden className="mt-0.5 h-3 w-3 shrink-0" />}
        {locked
          ? "Locked. Nobody new can join until the host unlocks it."
          : withServer
            ? "The link also signs people in to your music server as a guest. Only send it to friends, and don't post it anywhere."
            : "Anyone with the link or code can join, and sees everyone's names and songs. Only share it with people you trust."}
      </p>
    </Card>
  );
}

/** While a Jam is on. */
export function JamRoom() {
  const [adding, setAdding] = useState(false);
  const [ending, setEnding] = useState(false);
  const mayAdd = useJamStore(canAdd);
  const host = useJamStore(isHost);
  const alone = useJamStore((s) => s.members.length < 2);
  const { leave, send } = useJamStore.getState();
  const openPicker = mayAdd ? () => setAdding(true) : null;
  return (
    <>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="grid min-w-0 gap-4">
          {/* On phones the code comes first until somebody has joined */}
          {alone && <div className="lg:hidden"><Invite /></div>}
          <OfferedServer />
          <JamNow onAdd={openPicker} />
          <JamAux onPick={openPicker} />
          <JamDuel />
          <JamQueue onAdd={openPicker} />
        </div>
        <div className="grid min-w-0 gap-4">
          <div className={alone ? "max-lg:hidden" : undefined}><Invite /></div>
          <JamPeople />
          <JamOptions />
          <div className="flex flex-wrap justify-end gap-2">
            <JamKeepButton />
            {host && !alone && <Button variant="ghost" size="sm" onClick={() => setEnding(true)}>End for everyone</Button>}
            <Button variant="outline" size="sm" onClick={leave}><LogOut /> Leave</Button>
          </div>
        </div>
      </div>
      {adding && mayAdd && <JamPicker onClose={() => setAdding(false)} />}
      {ending && (
        <ConfirmDialog
          title="End the Jam for everyone?"
          description="The queue is deleted and the code stops working. If you only leave, the next person becomes the host."
          action="End it"
          permanent
          onConfirm={() => send({ type: "end" })}
          onClose={() => setEnding(false)}
        />
      )}
    </>
  );
}
