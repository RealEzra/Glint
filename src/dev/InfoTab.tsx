import { RefreshCw } from "lucide-react";
import type { Info } from "@/dev/info";
import { CopyButton, FactList, Section, Small, useAnswer } from "@/dev/parts";

const TITLES: [keyof Info, string][] = [["glint", "Glint"], ["system", "System"], ["storage", "Storage"], ["permissions", "Permissions"], ["works", "What works here"]];

export function InfoTab() {
  const [info, again] = useAnswer<Info>("info");
  if (!info) return <p className="p-4 text-xs text-muted-foreground">Looking…</p>;
  return (
    <div>
      <div className="flex gap-1.5 border-b border-border p-2">
        <CopyButton text={() => JSON.stringify(info, null, 2)} label="Copy all" />
        <Small onClick={again}><RefreshCw /> Look again</Small>
      </div>
      {TITLES.map(([id, title]) => Object.keys(info[id]).length > 0 && <Section key={id} title={title}><FactList facts={info[id]} /></Section>)}
    </div>
  );
}
