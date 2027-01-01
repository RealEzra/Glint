import { JamRoom } from "@/components/jam/JamRoom";
import { JamStart } from "@/components/jam/JamStart";
import { isDemoJam, isJamOn, useJamStore } from "@/store/jamStore";

/** Listening together with friends. */
export function JamView() {
  const on = useJamStore(isJamOn);
  const reconnecting = useJamStore((s) => s.phase === "reconnecting");
  return (
    <div className={on ? "mx-auto max-w-5xl space-y-5 p-4 sm:p-6" : "mx-auto max-w-3xl space-y-5 p-4 sm:p-6"}>
      <header>
        <h1 className="text-2xl font-bold tracking-tight">Jam</h1>
        <p className="text-sm text-muted-foreground">Listen to the same music as your friends, at the same time.</p>
      </header>
      {on && isDemoJam() && <p className="rounded-xl border border-primary/40 bg-primary/10 px-4 py-2.5 text-sm">This is a demo. These friends are made up, and nothing leaves this page.</p>}
      {reconnecting && <p role="status" className="rounded-xl border px-4 py-2.5 text-sm">The connection was lost. Your music plays on while Glint reconnects.</p>}
      {on ? <JamRoom /> : <JamStart />}
    </div>
  );
}
