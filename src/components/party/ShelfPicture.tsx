import type { ReactNode } from "react";
import { BunniesSitting, OneBunny } from "@/components/party/Bunnies";
import { Ball } from "@/components/party/DiscoBall";
import { MoonFace } from "@/components/party/FullMoon";
import { LunaPeeking, LunaSitting, LunaSleeping } from "@/components/party/Luna";
import { METALS } from "@/components/shared/VinylRecord";
import { usePartyStore } from "@/lib/party/partyStore";
import type { Surprise } from "@/lib/party/shelf";
import { STAR_PATH } from "@/lib/party/star";

/** Always the same places, so the pictures don't change each time Settings opens. */
function scattered(n: number, seed: number) {
  const next = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  return Array.from({ length: n }, () => ({ x: next(), y: next(), near: next() }));
}

const Scene = ({ children }: { children: ReactNode }) => <svg viewBox="0 0 96 72" preserveAspectRatio="xMidYMid slice">{children}</svg>;
const Star = ({ x, y, size, opacity }: { x: number; y: number; size: number; opacity?: number }) => (
  <path d={STAR_PATH} opacity={opacity} transform={`translate(${x - size / 2} ${y - size / 2}) scale(${size / 24})`} />
);

function Snow() {
  return (
    <Scene>
      {scattered(26, 31).map(({ x, y, near }, i) => <circle key={i} cx={x * 96} cy={y * 72} r={0.6 + near * 1.3} fill="#fff" opacity={0.35 + near * 0.5} />)}
      <linearGradient id="shelf-sky" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#5b4a9a" /><stop offset="1" stopColor="#e08a78" /></linearGradient>
      <rect x="28" y="24" width="40" height="40" rx="4" fill="url(#shelf-sky)" />
      <circle cx="56" cy="38" r="4.5" fill="#ffe3b8" />
      <path d="M28 54l11-10 9 8 8-6 12 10v4a4 4 0 0 1-4 4H32a4 4 0 0 1-4-4z" fill="#352b5c" />
      <path d="M27.6 27.5C27 23.5 31 22.4 35 21.6c5-1.2 10-1.6 15-1 6 .3 11 .4 15 2.2 2.6 1.1 3.8 2.7 3.4 4.7-1.8 1.4-3.6-.4-6 .3-3 1.2-5-.7-8-.5-2.600.2-4 1.6-6.6 1-3-.9-5 .5-7.600.2-2.4-.3-4.2-1.5-6.6-.6-2.200.8-4.4 1-6-.4Z" fill="#fff" />
    </Scene>
  );
}

function Rain() {
  return (
    <Scene>
      <g stroke="#cddcf5" strokeLinecap="round">
        {scattered(34, 12).map(({ x, y, near }, i) => {
          const long = 6 + near * 10;
          return <path key={i} d={`M${x * 104} ${y * 80 - 6}l${-long * 0.16} ${long}`} strokeWidth={0.6 + near * 0.6} opacity={0.25 + near * 0.5} />;
        })}
      </g>
    </Scene>
  );
}

function NewYear() {
  return (
    <Scene>
      <linearGradient id="shelf-gold" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#fff6df" /><stop offset="1" stopColor="#e2b464" /></linearGradient>
      <text x="48" y="55" textAnchor="middle" fontSize="54" fontWeight="200" fill="url(#shelf-gold)">3</text>
      <g fill="#f0d79a">
        <Star x={19} y={21} size={9} />
        <Star x={78} y={17} size={6} opacity={0.7} />
        <Star x={81} y={51} size={10} />
        <Star x={24} y={56} size={6} opacity={0.6} />
      </g>
    </Scene>
  );
}

function ShootingStar() {
  return (
    <Scene>
      <linearGradient id="shelf-trail" x1="0" x2="1"><stop stopColor="#fff" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient>
      {scattered(20, 58).map(({ x, y, near }, i) => <circle key={i} cx={x * 96} cy={y * 72} r={0.35 + near * 0.5} fill="#fff" opacity={0.3 + near * 0.4} />)}
      <g transform="rotate(-28 34 44)">
        <rect x="34" y="43.3" width="50" height="1.5" rx=".7" fill="url(#shelf-trail)" />
        <circle cx="34.5" cy="44" r="1.5" fill="#fff" />
      </g>
    </Scene>
  );
}

function Disco() {
  return (
    <>
      <Scene>
        <path d="M48 0v16" stroke="#fff" strokeOpacity="0.4" strokeWidth="0.8" />
        {scattered(12, 77).map(({ x, y, near }, i) => <ellipse key={i} cx={x * 96} cy={y * 72} rx={1.6 + near * 1.6} ry={1.1 + near * 1.1} fill={`hsl(${Math.round(near * 360)} 80% 82%)`} opacity={0.4} />)}
      </Scene>
      <Ball still />
    </>
  );
}

function Dust() {
  return (
    <Scene>
      <linearGradient id="shelf-cover" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#3f3a78" /><stop offset="1" stopColor="#c0586a" /></linearGradient>
      <mask id="shelf-wiped">
        <rect width="96" height="72" fill="#fff" />
        <path d="M22 50C34 26 44 26 44 38S58 50 76 20" fill="none" stroke="#000" strokeWidth="15" strokeLinecap="round" />
      </mask>
      <rect width="96" height="72" fill="url(#shelf-cover)" />
      <circle cx="62" cy="30" r="15" fill="#f2b482" />
      <g mask="url(#shelf-wiped)">
        <rect width="96" height="72" fill="#c8c0b2" opacity="0.42" />
        {scattered(150, 7).map(({ x, y, near }, i) => <circle key={i} cx={x * 96} cy={y * 72} r={0.25 + near ** 3 * 0.7} fill="#eee7d8" opacity={0.3 + near * 0.45} />)}
      </g>
    </Scene>
  );
}

function Groove() {
  return (
    <Scene>
      <circle cx="42" cy="46" r="40" fill="#0c0c0f" />
      {[37, 34.5, 32, 29.5, 27, 24.5].map((r) => <circle key={r} cx="42" cy="46" r={r} fill="none" stroke="#fff" strokeOpacity="0.11" strokeWidth="0.7" />)}
      <circle cx="42" cy="46" r="19.5" fill="none" stroke="#fff" strokeOpacity="0.32" strokeWidth="0.6" />
      <circle cx="42" cy="46" r="15" fill="#d07a4a" />
      <circle cx="42" cy="46" r="1.5" fill="#0c0c0f" />
      <path d="M86 6C84 26 74 34 59.5 38.5" fill="none" stroke="#d9dbe0" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M63.5 34.5l-6.5 2 1.3 4.3 6.5-2z" fill="#f2f3f5" />
      <circle cx="86" cy="6" r="5" fill="#8b8e96" />
    </Scene>
  );
}

function QuietLine() {
  return (
    <Scene>
      <rect x="22" y="22" width="52" height="7" rx="3.5" fill="#fff" opacity="0.92" />
      <rect x="33" y="34" width="30" height="4.5" rx="2.2" fill="#fff" opacity="0.45" />
      <text x="48" y="53" textAnchor="middle" fontSize="7" fill="#fff" opacity="0.85">A year ago today</text>
    </Scene>
  );
}

function Smile() {
  return (
    <Scene>
      <path d="M12 36H84M12 18H84M12 54H84" stroke="#fff" strokeOpacity="0.1" strokeWidth="0.7" />
      <path d="M12 20C24 21 30 54 48 54S72 21 84 20" fill="none" stroke="#ffb84d" strokeWidth="2.4" strokeLinecap="round" />
      <g fill="#ffb84d"><ellipse cx="41" cy="25" rx="2.6" ry="4.6" /><ellipse cx="55" cy="25" rx="2.6" ry="4.6" /></g>
    </Scene>
  );
}

function SideB() {
  return (
    <Scene>
      <rect x="15" y="14" width="66" height="44" rx="4" fill="#33343c" stroke="#fff" strokeOpacity="0.22" />
      <rect x="20" y="18.5" width="56" height="27" rx="2.5" fill="#f1e9d8" />
      <path d="M31 25h38M31 29.5h26" stroke="#8b8171" strokeWidth="1" />
      <text x="25.5" y="29.5" textAnchor="middle" fontSize="9" fontWeight="700" fill="#c8553d">B</text>
      <rect x="30" y="33" width="36" height="9.5" rx="4.7" fill="#1b1b20" />
      {[37, 59].map((x) => <circle key={x} cx={x} cy="37.7" r="3" fill="none" stroke="#f1e9d8" strokeWidth="1.6" strokeDasharray="1.6 1.54" />)}
      <path d="M31 57.5l2.5-8h29l2.5 8z" fill="#25262c" />
    </Scene>
  );
}

function Milestone() {
  const reached = usePartyStore((s) => s.reached);
  return <b>{(reached || 100).toLocaleString()}</b>;
}

function MetalRecord() {
  return (
    <span className="shelf-disc" style={{ background: METALS.gold }}>
      <i />
    </span>
  );
}

function MusicBox() {
  return (
    <Scene>
      <circle cx="48" cy="37" r="21" fill="none" stroke="#c9cee8" strokeOpacity="0.5" strokeWidth="1" />
      <circle cx="48" cy="37" r="5" fill="none" stroke="#c9cee8" strokeOpacity="0.5" strokeWidth="1" />
      {/* One more track after the last one */}
      <path d="M48 16A21 21 0 1 1 27.5 32" fill="none" stroke="#8c97d8" strokeWidth="4" />
      <path d="M33 22.5A21 21 0 0 1 38.5 18.3" fill="none" stroke="#ffd98a" strokeWidth="4" />
    </Scene>
  );
}

function Silence() {
  return (
    <Scene>
      <g stroke="#3a342b" strokeWidth="0.8" strokeOpacity="0.55">{[24, 30, 36, 42, 48].map((y) => <path key={y} d={`M14 ${y}H82`} />)}</g>
      <rect x="40" y="30" width="16" height="5" fill="#2b2620" />
      <text x="48" y="63" textAnchor="middle" fontSize="7" fontStyle="italic" fill="#3a342b">tacet</text>
    </Scene>
  );
}

function Rider() {
  return (
    <>
      <Scene>
        <circle cx="48" cy="58" r="38" fill="#0c0c0f" />
        {[34, 30, 26, 22].map((r) => <circle key={r} cx="48" cy="58" r={r} fill="none" stroke="#fff" strokeOpacity="0.13" strokeWidth="0.7" />)}
        <circle cx="48" cy="58" r="15" fill="#d07a4a" />
        <circle cx="48" cy="58" r="1.5" fill="#0c0c0f" />
      </Scene>
      <LunaSleeping />
    </>
  );
}

function WarmSpot() {
  return (
    <>
      <Scene>
        <rect x="8" y="26" width="80" height="44" rx="9" fill="#7a2f4d" />
        {[0, 1, 2, 3, 4, 5, 6].map((i) => <rect key={i} x={15 + i * 9.6} y="33" width="7" height="3.5" rx="1.7" fill="#fff" opacity={i < 6 ? 0.85 : 0.95} />)}
        <path d="M48 4c5 6 9 9 9 14.500a9 9 0 0 1-18 0c0-3.500 2-5.500 3.500-8 .8 2 1.800 3 3 3.500C45 10.500 45.500 7 48 4Z" fill="#f0a04b" />
      </Scene>
      <LunaSleeping />
    </>
  );
}

function TypingBunnies() {
  return (
    <>
      <Scene>
        {[0, 1, 2].map((row) => <g key={row} fill="#fff" opacity={0.22 + row * 0.08}>{[0, 1, 2, 3, 4, 5, 6].map((i) => <rect key={i} x={6 + i * 12 + row * 2.5} y={34 + row * 12} width="10" height="10" rx="2.5" />)}</g>)}
      </Scene>
      <BunniesSitting />
    </>
  );
}

function InTheCrate() {
  return (
    <>
      <Scene><rect x="9" y="17" width="40" height="40" rx="2" fill="#d9825b" transform="rotate(-5 29 37)" /></Scene>
      <LunaPeeking />
      <Scene>
        <rect x="40" y="25" width="38" height="38" rx="2" fill="#4f7f93" transform="rotate(4 59 44)" />
        <circle cx="60" cy="43" r="9" fill="#f0d8a8" />
        <path d="M0 54h96v18H0z" fill="#3b2415" />
        <path d="M0 54h96" stroke="#fff" strokeOpacity="0.2" />
      </Scene>
    </>
  );
}

function Constellation() {
  const head = [[38, 40], [55, 38], [64, 50], [56, 62], [40, 62], [30, 51]];
  const ears = [[[38, 40], [30, 22], [33, 9], [42, 24], [38, 40]], [[55, 38], [54, 21], [64, 8], [65, 24], [55, 38]]];
  const line = (spots: number[][]) => spots.map(([x, y]) => `${x},${y}`).join(" ");
  return (
    <Scene>
      {scattered(22, 91).map(({ x, y, near }, i) => <circle key={i} cx={x * 96} cy={y * 72} r={0.3 + near * 0.5} fill="#fff" opacity={0.25 + near * 0.35} />)}
      <g fill="none" stroke="#cdd6ff" strokeOpacity="0.55" strokeWidth="0.7">
        <polygon points={line(head)} />
        {ears.map((ear, i) => <polyline key={i} points={line(ear)} />)}
      </g>
      {[...head, ...ears.flatMap((ear) => ear.slice(1, 4))].map(([x, y], i) => <circle key={i} cx={x} cy={y} r={i < 6 ? 1.5 : 1} fill="#eef1ff" />)}
    </Scene>
  );
}

function LovedTape() {
  return (
    <Scene>
      <rect x="15" y="14" width="66" height="44" rx="4" fill="#26262c" stroke="#fff" strokeOpacity="0.2" />
      <path d="M20 18.5h56v20l-2 1.5.4 2-2.6 1-.4 2.3-2 .7H20z" fill="#efe6d2" />
      <path d="M20 37.5h54l-1.5 8H20z" fill="#3fa34d" opacity="0.85" />
      <path d="M25 26c4-4 6 3 10 0s6 2 10-1 7 2 12 0" fill="none" stroke="#4a463f" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M62 18.5c-1 9 2 18 1 27" fill="none" stroke="#8b7a55" strokeOpacity="0.4" />
      <rect x="31" y="31" width="34" height="10" rx="5" fill="#17171b" />
      {[38, 58].map((x) => <circle key={x} cx={x} cy="36" r="2.8" fill="none" stroke="#ece6d6" strokeWidth="1.5" strokeDasharray="1.5 1.43" />)}
      <rect x="-12" y="-3.5" width="24" height="7" fill="#e9d393" opacity="0.62" transform="translate(70 20) rotate(28)" />
    </Scene>
  );
}

function SideC() {
  return (
    <Scene>
      <rect x="13" y="12" width="70" height="46" rx="4" fill="#26262c" stroke="#fff" strokeOpacity="0.2" />
      <rect x="18" y="16.5" width="60" height="28" rx="2" fill="#f6f0e2" />
      <text x="23" y="26" fontSize="9" fontWeight="800" fill="#3a3630">C</text>
      <path d="M33 25.5h40" stroke="#3a3630" strokeOpacity="0.25" />
      <rect x="31" y="31" width="34" height="10" rx="5" fill="#17171b" />
      {[38, 58].map((x) => <circle key={x} cx={x} cy="36" r="2.8" fill="none" stroke="#ece6d6" strokeWidth="1.5" strokeDasharray="1.5 1.43" />)}
      <path d="M26 58l3-7h38l3 7" fill="none" stroke="#fff" strokeOpacity="0.2" />
    </Scene>
  );
}

function Ribboned() {
  return (
    <Scene>
      <rect x="13" y="10" width="70" height="46" rx="4" fill="#26262c" stroke="#fff" strokeOpacity="0.2" />
      <rect x="18" y="14.5" width="60" height="26" rx="2" fill="#f6f0e2" />
      <text x="48" y="23.5" textAnchor="middle" fontSize="8" fontStyle="italic" fontWeight="700" fill="#3a3630">For …</text>
      <rect x="31" y="27.5" width="34" height="10" rx="5" fill="#17171b" />
      {[38, 58].map((x) => <circle key={x} cx={x} cy="32.5" r="2.8" fill="none" stroke="#ece6d6" strokeWidth="1.5" strokeDasharray="1.5 1.43" />)}
      <rect x="12.5" y="44" width="71" height="5.5" fill="#d5566b" />
      <g transform="translate(66 46.5)">
        <path d="M-1 1q-3 9-10 14l5 0 2 4q6-8 5-18zM1 1q3 8 9 13l-5 0-1 4q-6-8-5-17z" fill="#9c2a3f" />
        <path d="M0 0C-4-8-13-10-15-6s0 9 4 10S-3 2 0 0ZM0 0C4-8 13-10 15-6s0 9-4 10S3 2 0 0Z" fill="#e8667a" stroke="#8f2338" strokeWidth="0.6" />
        <rect x="-2.6" y="-3.2" width="5.2" height="6.4" rx="2" fill="#c8485e" />
      </g>
    </Scene>
  );
}

function BarLamps() {
  return (
    <Scene>
      <linearGradient id="shelf-lamp" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#ffd79a" stopOpacity="0.75" /><stop offset="1" stopColor="#ffb566" stopOpacity="0" /></linearGradient>
      {[20, 48, 76].map((x) => (
        <g key={x}>
          <path d={`M${x - 6} 23L${x - 17} 62H${x + 17}L${x + 6} 23Z`} fill="url(#shelf-lamp)" />
          <path d={`M${x} 0v12`} stroke="#0d0907" strokeWidth="1" />
          <path d={`M${x - 8} 23a8 11 0 0 1 16 0z`} fill="#6f2f28" />
          <ellipse cx={x} cy="23" rx="5" ry="2" fill="#fff2cf" />
        </g>
      ))}
      <path d="M0 61h96v11H0z" fill="#5a3623" />
      <path d="M0 61h96" stroke="#c98f5c" strokeWidth="0.8" />
      <path d="M57 48h8l-1 13h-6z" fill="#f3dcae" opacity="0.75" />
    </Scene>
  );
}

function RainbowOver() {
  return (
    <Scene>
      <g fill="none" strokeWidth="3.2" strokeOpacity="0.8">
        {["#e85a5a", "#f29a4a", "#f2dc62", "#5cc08c", "#5a86e0", "#9460cf"].map((color, i) => <circle key={color} cx="48" cy="70" r={44 - i * 3.2} stroke={color} />)}
      </g>
      <g fill="#fff" opacity="0.92"><circle cx="12" cy="62" r="8" /><circle cx="21" cy="65" r="7" /><circle cx="78" cy="65" r="7" /><circle cx="87" cy="61" r="9" /></g>
    </Scene>
  );
}

function EyesInTheDark() {
  return (
    <Scene>
      {[34, 62].map((x) => <g key={x}><ellipse cx={x} cy="36" rx="8" ry="6.5" fill="#cfc63a" /><ellipse cx={x + 1.5} cy="36" rx="2.3" ry="5.2" fill="#0b0808" /></g>)}
    </Scene>
  );
}

function BirthdayCandle() {
  return (
    <Scene>
      <circle cx="48" cy="25" r="17" fill="#ffb454" opacity="0.18" />
      <path d="M48 12c4.5 6 6 9 6 12a6 6 0 0 1-12 0c0-3 1.5-6 6-12Z" fill="#ffa63d" />
      <path d="M48 20c2 3 3 4.5 3 6a3 3 0 0 1-6 0c0-1.5 1-3 3-6Z" fill="#fff1c4" />
      <rect x="43.5" y="34" width="9" height="40" rx="1.8" fill="#f4ead8" />
      <path d="M43.5 42l9-4v5l-9 4zM43.5 54l9-4v5l-9 4zM43.5 66l9-4v5l-9 4z" fill="#d0655a" />
    </Scene>
  );
}

function FortyFive() {
  return (
    <Scene>
      <circle cx="48" cy="36" r="29" fill="#0c0c0f" />
      {[26, 23, 20].map((r) => <circle key={r} cx="48" cy="36" r={r} fill="none" stroke="#fff" strokeOpacity="0.14" strokeWidth="0.7" />)}
      <circle cx="48" cy="36" r="16" fill="#f0c463" />
      <circle cx="48" cy="36" r="5" fill="#2b1420" />
      <text x="48" y="28.5" textAnchor="middle" fontSize="7" fontWeight="800" fill="#2b1420">45</text>
    </Scene>
  );
}

function Morning() {
  return (
    <Scene>
      <circle cx="48" cy="54" r="24" fill="#ffe9b8" opacity="0.3" />
      <circle cx="48" cy="54" r="14" fill="#fff0cb" />
      <path d="M0 56q20-7 42-1t54-3v20H0z" fill="#3a3157" />
    </Scene>
  );
}

function Deckmates() {
  return (
    <>
      <Scene>
        {[26, 70].map((x) => <g key={x}><ellipse cx={x} cy="58" rx="21" ry="8" fill="#15151a" stroke="#fff" strokeOpacity="0.16" /><ellipse cx={x} cy="58" rx="8" ry="3" fill={x < 48 ? "#d9825b" : "#5f93a8"} /></g>)}
      </Scene>
      <OneBunny who="chunky" />
      <OneBunny who="quinn" />
    </>
  );
}

function TwoBits() {
  return (
    <Scene>
      {[[10, 40, 34, "#b9793f"], [52, 32, 34, "#d19a5c"]].map(([x, y, width, fill]) => (
        <g key={x}>
          <rect x={x} y={y} width={width} height="18" rx="4" fill={fill as string} stroke="#000" strokeOpacity="0.3" />
          <rect x={(x as number) + 4} y={(y as number) + 11} width={(width as number) - 8} height="2.5" rx="1.2" fill="#3a2212" />
        </g>
      ))}
      <path d="M70 27 84 7" stroke="#c99a62" strokeWidth="2.4" strokeLinecap="round" />
      <ellipse cx="69" cy="28" rx="3.4" ry="4.4" fill="#e9cb9f" transform="rotate(35 69 28)" />
      <path d="M58 24l-4-5M64 20l-1-6M22 33l-3-5M29 32v-6" stroke="#fff" strokeOpacity="0.55" strokeWidth="1.3" strokeLinecap="round" />
    </Scene>
  );
}

const PICTURES: Record<Surprise, () => ReactNode> = {
  luna: () => <LunaSitting />,
  bunnies: () => <BunniesSitting />,
  snow: Snow,
  rain: Rain,
  newyear: NewYear,
  star: ShootingStar,
  disco: Disco,
  dust: Dust,
  award: MetalRecord,
  note: QuietLine,
  groove: Groove,
  milestone: Milestone,
  smile: Smile,
  "side-b": SideB,
  hidden: MusicBox,
  silence: Silence,
  rider: Rider,
  deckmates: Deckmates,
  knock: TwoBits,
  crate: InTheCrate,
  earphones: () => <BunniesSitting earphones />,
  constellation: Constellation,
  worn: LovedTape,
  "side-c": SideC,
  ribbon: Ribboned,
  ears: () => <BunniesSitting />,
  moon: MoonFace,
  lastcall: BarLamps,
  rainbow: RainbowOver,
  halloween: EyesInTheDark,
  birthday: BirthdayCandle,
  speed: FortyFive,
  morning: Morning,
  streak: WarmSpot,
  typing: TypingBunnies,
  party: () => null,
};

/** A small picture of a surprise, or a plain outline for one that wasn't found yet. */
export function ShelfPicture({ of }: { of: Surprise | null }) {
  if (!of) return <span aria-hidden className="shelf-picture shelf-empty"><Scene><Star x={48} y={36} size={17} /></Scene></span>;
  const Picture = PICTURES[of];
  return <span aria-hidden data-of={of} className="shelf-picture"><Picture /></span>;
}
