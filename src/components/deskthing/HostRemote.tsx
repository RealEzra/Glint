import { useCallback, useEffect, useState } from "react";
import { Check, ClipboardCheck, Lightbulb, X } from "lucide-react";
import { PhoneDialog } from "@/components/deskthing/PhoneDialog";
import { SwitchRow } from "@/components/settings/controls";
import { Button } from "@/components/ui/button";
import { followHost, useHostRemote } from "@/lib/companion/hostRemote";
import type { PhoneRequest } from "@/lib/stream/phoneRequests";
import { cn } from "@/lib/utils";

function RequestRow({ request, busy, onAnswer }: { request: PhoneRequest; busy: boolean; onAnswer: (accept: boolean) => void }) {
  const { title, artist, user, state } = request;
  return (
    <li className="flex items-center gap-2 rounded-2xl border bg-card/60 py-2 pr-2 pl-4">
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-sm font-medium wrap-anywhere">{title}{artist && <span className="font-normal text-muted-foreground"> · {artist}</span>}</p>
        <p className="truncate text-xs text-muted-foreground">{state === "playing" ? "Playing now" : state === "waiting" ? "Up next" : "New"} · from {user}</p>
      </div>
      {state !== "playing" && (
        <Button variant={state === "asking" ? "secondary" : "ghost"} size="icon" className="h-11 w-11 shrink-0 rounded-full" disabled={busy} aria-label={state === "asking" ? `Turn down ${title}` : `Remove ${title}`} onClick={() => onAnswer(false)}><X /></Button>
      )}
      {state === "asking" && (
        <Button size="icon" className="h-11 w-11 shrink-0 rounded-full" disabled={busy} aria-label={`Accept ${title}`} onClick={() => onAnswer(true)}><Check /></Button>
      )}
    </li>
  );
}

function HostRemote({ onClose }: { onClose: () => void }) {
  const { requests, lights, busy, error, act } = useHostRemote();
  const gone = !requests && !lights;
  // The computer took the permission back
  useEffect(() => {
    if (gone) onClose();
  }, [gone, onClose]);

  const asking = requests?.items.filter((r) => r.state === "asking") ?? [];
  const taken = requests?.items.filter((r) => r.state !== "asking") ?? [];
  const row = (r: PhoneRequest) => <RequestRow key={r.id} request={r} busy={busy} onAnswer={(accept) => void act({ type: "answer", id: r.id, accept })} />;

  return (
    <PhoneDialog label="Requests and lights" title={requests ? "Song requests" : "Lights"} onClose={onClose}>
      {lights && (
        <div className="flex items-center gap-3 rounded-2xl border bg-card/60 px-4 py-3">
          <Lightbulb className={cn("h-5 w-5 shrink-0", lights.on ? "text-primary" : "text-muted-foreground")} />
          <div className="flex-1"><SwitchRow label="Lights" desc={lights.on ? "They follow the music" : "Off"} checked={lights.on} disabled={busy} onChange={(on) => void act({ type: "lights", on })} /></div>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {requests && (
        <>
          {requests.problem && !error && <p role="status" className="text-sm text-muted-foreground">{requests.problem}</p>}
          {asking.length > 0 && <ul aria-label="To approve" className="space-y-2">{asking.map(row)}</ul>}
          {taken.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-xs font-medium text-muted-foreground">Accepted</h3>
              <ul className="space-y-2">{taken.map(row)}</ul>
            </section>
          )}
          {requests.items.length === 0 && <p className="py-10 text-center text-sm text-muted-foreground">No requests right now. New ones show up here by themselves.</p>}
        </>
      )}
    </PhoneDialog>
  );
}

/** Web player: opens the song requests and the lights, on devices that may change them. Everywhere else there's nothing. */
export function HostRemoteButton({ className, onOpen }: { className?: string; onOpen?: () => void }) {
  const [open, setOpen] = useState(false);
  const { requests, lights } = useHostRemote();
  useEffect(followHost, []);
  const close = useCallback(() => setOpen(false), []);
  if (!requests && !lights) return null;
  const waiting = requests?.items.filter((r) => r.state === "asking").length ?? 0;
  const label = !requests ? "Lights" : waiting ? `Song requests, ${waiting} to approve` : "Song requests";
  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={label}
        title={label}
        className={cn("relative shrink-0 rounded-full", className)}
        onClick={() => {
          onOpen?.();
          setOpen(true);
        }}
      >
        {requests ? <ClipboardCheck /> : <Lightbulb />}
        {waiting > 0 && (
          <span aria-hidden className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold leading-none tabular-nums text-primary-foreground">{waiting > 9 ? "9+" : waiting}</span>
        )}
      </Button>
      {open && <HostRemote onClose={close} />}
    </>
  );
}
