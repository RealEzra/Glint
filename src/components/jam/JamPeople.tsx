import { useState } from "react";
import { Check, Crown, Loader2, CircleSlash, MoreHorizontal, UserMinus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { SwitchRow } from "@/components/settings/controls";
import type { JamMember } from "@/lib/jam/protocol";
import { cn } from "@/lib/utils";
import { isHost, useJamStore } from "@/store/jamStore";

/** Each person keeps one color for the whole Jam. */
const hueOf = (id: number) => (id * 137) % 360;

function status(member: JamMember, songOn: boolean): { text: string; icon: React.ReactNode } | null {
  if (!member.here) return { text: "Reconnecting…", icon: <Loader2 className="animate-spin motion-reduce:animate-none" /> };
  if (!songOn) return null;
  if (member.has === "yes") return { text: "Has this song", icon: <Check className="text-primary" /> };
  if (member.has === "no") return { text: "Doesn't have this song", icon: <CircleSlash /> };
  return { text: "Looking for this song…", icon: null };
}

function KickDialog({ member, onClose }: { member: JamMember; onClose: () => void }) {
  const [lock, setLock] = useState(true);
  const send = useJamStore((s) => s.send);
  return (
    <ConfirmDialog
      title={`Remove ${member.name}?`}
      description="Their songs leave the queue too. They still know the code, so lock the Jam if they shouldn't come back."
      action="Remove"
      onClose={onClose}
      onConfirm={() => {
        if (lock) send({ type: "settings", change: { locked: true } });
        send({ type: "kick", member: member.id });
      }}
    >
      <SwitchRow label="Lock the Jam" desc="Nobody new can join until you unlock it." checked={lock} onChange={setLock} />
    </ConfirmDialog>
  );
}

export function JamPeople() {
  const members = useJamStore((s) => s.members);
  const host = useJamStore((s) => s.host);
  const you = useJamStore((s) => s.you);
  const songOn = useJamStore((s) => s.now !== null);
  const youHost = useJamStore(isHost);
  const send = useJamStore((s) => s.send);
  const [removing, setRemoving] = useState<JamMember | null>(null);
  return (
    <Card className="p-4 sm:p-5">
      <h2 className="mb-3 font-semibold">{members.length === 1 ? "Only you so far" : `${members.length} people`}</h2>
      <ul className="space-y-2.5">
        {members.map((m) => {
          const shown = status(m, songOn);
          return (
            <li key={m.id} className="flex items-center gap-3">
              <span aria-hidden className={cn("jam-face", !m.here && "opacity-50")} style={{ "--hue": hueOf(m.id) } as React.CSSProperties}>
                {[...m.name][0].toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 text-sm">
                  <span className="truncate font-medium">{m.name}</span>
                  {m.id === you && <span className="shrink-0 text-xs text-muted-foreground">you</span>}
                  {m.id === host && <Crown role="img" aria-label="Host" className="h-3.5 w-3.5 shrink-0 text-primary" />}
                </p>
                {shown && <p className="flex items-center gap-1 text-xs text-muted-foreground [&_svg]:h-3 [&_svg]:w-3">{shown.icon}{shown.text}</p>}
              </div>
              {youHost && m.id !== you && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" className="-mr-1.5 rounded-full" aria-label={`Options for ${m.name}`}><MoreHorizontal /></Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {m.here && <DropdownMenuItem onSelect={() => send({ type: "host", member: m.id })}><Crown /> Make host</DropdownMenuItem>}
                    <DropdownMenuItem onSelect={() => setRemoving(m)}><UserMinus /> Remove</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </li>
          );
        })}
      </ul>
      {removing && <KickDialog member={removing} onClose={() => setRemoving(null)} />}
    </Card>
  );
}
