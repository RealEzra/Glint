import { useEffect } from "react";
import { Check, Link2, LogOut, Users } from "lucide-react";
import { JamCombo } from "@/components/jam/JamCombo";
import { JamReactions } from "@/components/jam/JamReactions";
import { useCopyLink } from "@/components/jam/useCopyLink";
import { Button } from "@/components/ui/button";
import { showCode } from "@/lib/jam/protocol";
import { watchJamEffects } from "@/lib/jam/shareEffects";
import { useAppStore } from "@/store/appStore";
import { notePlayedSongs } from "@/store/jamPlayedStore";
import { isJamOn, useJamStore } from "@/store/jamStore";

/** A small bar above the player on every page but the Jam's own, which has all of this. */
function JamBar() {
  const navigate = useAppStore((s) => s.navigate);
  const code = useJamStore((s) => s.code);
  const shown = useJamStore((s) => s.codeShown);
  const people = useJamStore((s) => s.members.filter((m) => m.here).length);
  const reconnecting = useJamStore((s) => s.phase === "reconnecting");
  const leave = useJamStore((s) => s.leave);
  const { copied, copy } = useCopyLink();
  if (!code) return null;
  return (
    <section aria-label="Jam" className="jam-bar solid-panel fixed z-30 flex items-center rounded-full p-1 shadow-xl">
      <button
        type="button"
        title="Open the Jam"
        onClick={() => navigate({ type: "jam" })}
        className="flex h-8 cursor-pointer items-center gap-2 rounded-full pl-3 pr-2 text-xs font-medium hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Users className="h-4 w-4 text-primary" aria-hidden />
        {reconnecting ? (
          <span role="status">Reconnecting…</span>
        ) : (
          <>
            <span className="tabular-nums" aria-label={`${people} ${people === 1 ? "person" : "people"} in the Jam`}>{people}</span>
            <span className={shown ? "font-mono tracking-wide" : undefined}>{shown ? showCode(code) : "Jam"}</span>
          </>
        )}
      </button>
      <Button variant="ghost" size="icon-sm" className="rounded-full" aria-label={copied ? "Link copied" : "Copy the Jam's link"} title="Copy the Jam's link" onClick={() => void copy()}>
        {copied ? <Check /> : <Link2 />}
      </Button>
      <Button variant="ghost" size="icon-sm" className="rounded-full" aria-label="Leave the Jam" title="Leave the Jam" onClick={leave}><LogOut /></Button>
    </section>
  );
}

/** Keeps a Jam going on every page. */
export function JamHost() {
  const on = useJamStore(isJamOn);
  const surprises = useAppStore((s) => s.surprises);
  const onItsPage = useAppStore((s) => s.route.type === "jam");
  useEffect(notePlayedSongs, []);
  useEffect(watchJamEffects, []);
  useEffect(() => useJamStore.getState().resume(), []);
  if (!on) return null;
  return (
    <>
      {!onItsPage && <JamBar />}
      <JamReactions />
      {surprises && <JamCombo />}
    </>
  );
}
