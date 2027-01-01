import { type CSSProperties, type KeyboardEvent, type PointerEvent, useRef, useState } from "react";
import { ArrowLeft, Footprints, Speaker, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useMusicPulse } from "@/hooks/useMusicPulse";
import { doorsBetween, DOORS, PLAN, placeText, ROOMS, type Spot } from "@/lib/local/walk";
import { useEffectsStore } from "@/store/effectsStore";
import { STEP_MS, useWalkStore } from "@/store/walkStore";

const KEYS: Record<string, [x: number, y: number]> = { ArrowLeft: [-2, 0], ArrowRight: [2, 0], ArrowUp: [0, -2], ArrowDown: [0, 2] };
const DOOR = 9;

/** Opens the map. */
export function WalkButton({ onClick }: { onClick: () => void }) {
  const on = useEffectsStore((s) => s.effects.walk !== null);
  return (
    <button type="button" className="fx-walk-open" onClick={onClick}>
      <svg aria-hidden viewBox="-1 -1 102 66"><Walls /><circle cx="24" cy="24" r="6" /></svg>
      <span className="min-w-0 flex-1">
        <span className="fx-heading block">Walk around the music</span>
        <span className="block text-xs text-muted-foreground">Hear it from the next room, a stadium or underwater</span>
      </span>
      {on && <span className="text-xs font-medium text-primary">On</span>}
    </button>
  );
}

export function WalkHeader({ onBack, onClose }: { onBack: () => void; onClose: () => void }) {
  const on = useEffectsStore((s) => s.effects.walk !== null);
  return (
    <div className="flex shrink-0 items-center gap-1 py-2.5 pl-3 pr-3">
      <Button aria-label="Back to effects" variant="ghost" size="icon-sm" className="rounded-full" autoFocus onClick={onBack}><ArrowLeft /></Button>
      <h2 className="ml-1 mr-auto text-base font-semibold leading-tight">Walk around</h2>
      <Switch aria-label="Walk around the music" className="mr-1" checked={on} onCheckedChange={useWalkStore.getState().setOn} />
      <Button aria-label="Close effects" variant="ghost" size="icon-sm" className="rounded-full" onClick={onClose}><X /></Button>
    </div>
  );
}

/** A floor plan with you and the speaker. Both can be dragged, and a click walks there. */
export function WalkMap() {
  const walk = useEffectsStore((s) => s.effects.walk);
  const last = useWalkStore((s) => s.last);
  const strolling = useWalkStore((s) => s.strolling);
  const { moveTo, walkTo, moveSpeaker, setStrolling } = useWalkStore.getState();
  const map = useRef<HTMLDivElement>(null);
  const waves = useRef<HTMLSpanElement>(null);
  useMusicPulse(waves);
  const [dragged, setDragged] = useState<"you" | "speaker" | null>(null);
  const { speakerX, speakerY, ...you } = walk ?? last;
  const speaker = { x: speakerX, y: speakerY };

  const spotOf = (e: PointerEvent): Spot => {
    const box = map.current!.getBoundingClientRect();
    return { x: ((e.clientX - box.left) / box.width) * PLAN.width, y: ((e.clientY - box.top) / box.height) * PLAN.height };
  };
  const drag = (what: "you" | "speaker") => ({
    "data-dragged": dragged === what,
    onPointerDown: (e: PointerEvent) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragged(what);
    },
    onPointerMove: (e: PointerEvent) => dragged === what && (what === "you" ? moveTo : moveSpeaker)(spotOf(e)),
    onPointerUp: () => setDragged(null),
    onPointerCancel: () => setDragged(null),
    onLostPointerCapture: () => setDragged(null),
    onKeyDown: (e: KeyboardEvent) => {
      const by = KEYS[e.key];
      if (!by || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      const from = what === "you" ? you : speaker;
      (what === "you" ? moveTo : moveSpeaker)({ x: from.x + by[0], y: from.y + by[1] });
    },
  });
  const place = ({ x, y }: Spot) => ({ left: `${x}%`, top: `${(y / PLAN.height) * 100}%`, "--walk-step": `${STEP_MS + 20}ms` }) as CSSProperties;
  const way = [speaker, ...doorsBetween(speaker, you), you].map(({ x, y }) => `${x},${y}`).join(" ");

  return (
    <div className="fx-body">
      <div
        ref={map}
        className="fx-map"
        data-on={walk !== null}
        onPointerDown={(e) => e.button === 0 && walkTo(spotOf(e))}
        onContextMenu={(e) => e.preventDefault()}
      >
        <svg aria-hidden viewBox={`0 0 ${PLAN.width} ${PLAN.height}`}>
          <Floors />
          <polyline className="fx-map-way" points={way} />
          <Walls />
        </svg>
        {ROOMS.map(({ id, name, x, y, height }) => <span key={id} className="fx-map-name" style={{ left: `${x + 2.5}%`, top: `${((y + height) / PLAN.height) * 100}%` }}>{name}</span>)}
        <span ref={waves} aria-hidden className="fx-map-waves" style={place(speaker)}><i /><i /></span>
        <button type="button" aria-label="Speaker. Move it with the arrow keys" title="Drag the speaker somewhere else" className="fx-map-speaker" style={place(speaker)} {...drag("speaker")}><Speaker aria-hidden /></button>
        <button type="button" aria-label="You. Walk with the arrow keys" title="Drag yourself around" className="fx-map-you" style={place(you)} {...drag("you")} />
      </div>
      <p role="status" className="text-center text-xs text-muted-foreground">{walk ? placeText(walk) : "Click a room to walk there, or drag yourself or the speaker"}</p>
      <div className="flex justify-center">
        <button type="button" className="fx-chip" aria-pressed={strolling} title="Walks from room to room by itself" onClick={() => setStrolling(!strolling)}><Footprints aria-hidden className="h-3.5 w-3.5" /> Stroll by itself</button>
      </div>
      <p className="text-center text-xs text-muted-foreground">Best with headphones.</p>
    </div>
  );
}

function Walls() {
  const { width, height } = PLAN;
  const [stadium, pool, next, living] = DOORS;
  const gap = DOOR / 2;
  return (
    <path
      className="fx-map-walls"
      d={[
        `M0 0H${width}V${height}H0Z`,
        `M46 0V${stadium.y - gap}M46 ${stadium.y + gap}V38`,
        `M0 38H${living.x - gap}M${living.x + gap} 38H${pool.x - gap}M${pool.x + gap} 38H${width}`,
        `M34 38V${next.y - gap}M34 ${next.y + gap}V${height}`,
      ].join("")}
    />
  );
}

/** What makes each room look like itself, drawn like a plan. */
function Floors() {
  return (
    <>
      {ROOMS.map(({ id, x, y, width, height }) => <rect key={id} className="fx-map-floor" data-room={id} x={x} y={y} width={width} height={height} />)}
      <g className="fx-map-things">
        {/* A rug, a sofa and a plant */}
        <rect x="13" y="13" width="20" height="12" rx="1" />
        <path d="M13 29.5h20v4.5H13zM15.5 29.5v-1.5h15v1.5M23 29.5V34" />
        <circle cx="41.5" cy="4.5" r="2.2" />
        {/* A bed and a wardrobe */}
        <path d="M3 45h14v12H3zM3 47.5h4.5v3H3M3 51.5h4.5v3H3M9.5 45v12" />
        <rect x="22" y="59" width="9" height="3.5" />
        {/* The stands, and the field */}
        <rect x="60" y="11" width="26" height="16" rx="1" />
        <path d="M73 11v16" />
        <circle cx="73" cy="19" r="3.2" />
        <rect x="55" y="7" width="36" height="24" rx="8" />
        <rect x="52" y="4" width="42" height="30" rx="11" />
      </g>
      <g className="fx-map-water">
        {[44, 49, 54, 59].map((y, i) => <path key={y} d={`M${38 + (i % 2) * 5} ${y}${"q2.5 -2 5 0t5 0".repeat(5)}`} />)}
      </g>
    </>
  );
}
