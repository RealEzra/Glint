import { useState } from "react";
import { Bug } from "lucide-react";
import { Small, useAsk } from "@/dev/parts";

/** Asks first what may be in the file, since it may go to someone else. */
export function SnapshotButton() {
  const ask = useAsk();
  const [open, setOpen] = useState(false);
  const [keepPersonal, setKeepPersonal] = useState(false);
  const [state, setState] = useState<"" | "busy" | "saved">("");
  const save = async () => {
    setState("busy");
    const saved = await ask<boolean>("snapshot", { keepPersonal });
    setState(saved ? "saved" : "");
  };
  return (
    <div className="border-b border-border">
      <div className="flex items-center justify-between gap-2 px-2 py-1.5">
        <Small active={open} aria-expanded={open} onClick={() => { setOpen(!open); setState(""); }}><Bug /> Bug snapshot</Small>
      </div>
      {open && (
        <div className="space-y-2 px-3 pb-3 text-xs">
          <p className="text-muted-foreground">Saves the logs, state, versions and performance in one file. Passwords and keys are never in it.</p>
          <label className="flex cursor-pointer items-start gap-2">
            <input type="checkbox" checked={!keepPersonal} onChange={(e) => { setKeepPersonal(!e.target.checked); setState(""); }} className="mt-0.5 accent-[var(--primary)]" />
            <span>Remove personal details<span className="block text-[11px] text-muted-foreground">Songs, people, folders and addresses. Look through the file before you share it, in case something is left.</span></span>
          </label>
          <div className="flex items-center gap-2">
            <Small disabled={state === "busy"} onClick={() => void save()}>{state === "busy" ? "Collecting…" : "Save"}</Small>
            {state === "saved" && <span role="status" className="text-muted-foreground">Saved.</span>}
          </div>
        </div>
      )}
    </div>
  );
}
