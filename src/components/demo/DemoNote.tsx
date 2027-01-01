import { isDemoMode } from "@/lib/runtime";

/** Says that something on a page is made up. Only shows in the web demo. */
export function DemoNote({ children }: { children: string }) {
  if (!isDemoMode()) return null;
  return <p role="note" className="rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-xs">{children}</p>;
}
