import type { JamScore } from "@/lib/jam/protocol";
import { useAppStore } from "@/store/appStore";

/** The aux cable ties itself into a bow when two people are first together. */
export function AuxBow({ tie: [one, other] }: { tie: [JamScore, JamScore] }) {
  const surprises = useAppStore((s) => s.surprises);
  if (!surprises) return null;
  return (
    <div className="jam-bow">
      <svg aria-hidden viewBox="0 0 120 64">
        <path pathLength={1} d="M22 57C34 52 50 40 60 26C48 2 20 0 18 15C17 30 46 32 60 26C74 32 103 30 102 15C100 0 72 2 60 26C70 40 86 52 98 57" />
        <g className="jam-bow-ends">
          <path d="M53 21h14v11H53z" />
          <path d="M22 57l-9 4M98 57l9 4" />
          <path d="M13 61l-7 3M107 61l7 3" />
        </g>
      </svg>
      <p className="min-w-0 text-sm wrap-anywhere"><b className="font-medium">{one.name}</b> and <b className="font-medium">{other.name}</b>, you two should make a mixtape.</p>
    </div>
  );
}
