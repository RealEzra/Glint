import { Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { showCode } from "@/lib/jam/protocol";
import { useJamStore } from "@/store/jamStore";

/** The Jam's code, or only dots until someone wants to see it. */
export function JamCode({ code }: { code: string }) {
  const shown = useJamStore((s) => s.codeShown);
  return shown ? <span className="select-text">{showCode(code)}</span> : <><span aria-hidden>{showCode("••••••••")}</span><span className="sr-only">Hidden</span></>;
}

export function ShowCodeButton() {
  const { codeShown, showCode } = useJamStore();
  const does = codeShown ? "Hide the code" : "Show the code";
  return <Button type="button" variant="ghost" size="icon-sm" className="shrink-0 rounded-full" aria-label={does} title={codeShown ? does : `${does}. It's hidden in case you share your screen or stream.`} onClick={() => showCode(!codeShown)}>{codeShown ? <EyeOff /> : <Eye />}</Button>;
}
