import type { MiniLayout } from "@/lib/miniWidget";
import type { CoverShape, UiStyle, WidgetLayout } from "@/store/appStore";

/** Just enough of each theme to tell them apart: page, panel, outline, corner size and shadow. */
const THEMES: Record<UiStyle, { page: string; panel: string; line: string; radius: number; shadow?: string; ink: string; dot: string }> = {
  classic: { page: "#0f1012", panel: "transparent", line: "transparent", radius: 4, ink: "#e8e8ea", dot: "#1db954" },
  glass: { page: "linear-gradient(135deg,#4c3a8f,#1e6b7a)", panel: "rgba(255,255,255,.18)", line: "rgba(255,255,255,.4)", radius: 8, ink: "#fff", dot: "#fff" },
  material: { page: "#1c1826", panel: "#332a47", line: "transparent", radius: 12, ink: "#e9e0ff", dot: "#a478ff" },
  liquid: { page: "linear-gradient(135deg,#0c5c8f,#7a2f7d)", panel: "rgba(255,255,255,.1)", line: "rgba(255,255,255,.75)", radius: 16, ink: "#fff", dot: "#d6f1ff" },
  hardware: { page: "#d9d7cf", panel: "#f2f1ec", line: "#b9b6aa", radius: 4, ink: "#2a2a28", dot: "#ff5a1f" },
  brutalist: { page: "#ffd84d", panel: "#fffdf7", line: "#111", radius: 0, shadow: "3px 3px 0 #111", ink: "#111", dot: "#ff4fa0" },
  neumorphic: { page: "#dfe4ec", panel: "#e3e7ee", line: "transparent", radius: 10, shadow: "3px 3px 6px #b4bcc9,-3px -3px 6px #fff", ink: "#5b6577", dot: "#7a8aa6" },
  hifi: { page: "#07090c", panel: "#12151a", line: "#3a414b", radius: 2, ink: "#5ff5c8", dot: "#ffb347" },
  swiss: { page: "#fff", panel: "#fff", line: "#111", radius: 0, ink: "#111", dot: "#e4002b" },
  fluent: { page: "#c7d8ea", panel: "rgba(255,255,255,.72)", line: "rgba(255,255,255,.95)", radius: 5, shadow: "0 2px 5px rgba(0,0,0,.18)", ink: "#23303f", dot: "#0067c0" },
};

export function ThemePreview({ style }: { style: UiStyle }) {
  const t = THEMES[style];
  return (
    <span aria-hidden className="flex h-12 w-full items-center justify-center overflow-hidden rounded-md px-2" style={{ background: t.page }}>
      <span
        className="flex h-8 w-full max-w-24 items-center gap-1.5 px-1.5"
        style={{ background: t.panel, border: `1px solid ${t.line}`, borderRadius: t.radius, boxShadow: t.shadow }}
      >
        <span className="h-5 w-5 shrink-0" style={{ background: t.dot, borderRadius: Math.min(t.radius, 6) }} />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="h-1 w-4/5" style={{ background: t.ink }} />
          <span className="h-1 w-1/2 opacity-50" style={{ background: t.ink }} />
        </span>
      </span>
    </span>
  );
}

/** The mini widget's layouts, drawn to the same scale. */
export function MiniLayoutPreview({ layout }: { layout: MiniLayout }) {
  const line = (x: number, y: number, w: number, faint = false) => <rect x={x} y={y} width={w} height="2" rx="1" opacity={faint ? 0.35 : 0.8} />;
  const cover = (x: number, y: number, size: number) => <rect x={x} y={y} width={size} height={size} rx="2" className="text-primary" fill="currentColor" />;
  return (
    <svg aria-hidden viewBox="0 0 80 48" className="h-12 w-full rounded-md bg-muted/60" fill="currentColor">
      {layout === "bar" && (
        <>
          <rect x="10" y="18" width="60" height="12" rx="3" opacity=".14" />
          {cover(12, 20, 8)}{line(23, 21, 18)}{line(23, 25, 12, true)}
          <circle cx="56" cy="24" r="1.5" opacity=".6" /><circle cx="62" cy="24" r="1.5" opacity=".6" />
        </>
      )}
      {layout === "card" && (
        <>
          <rect x="10" y="11" width="60" height="26" rx="3" opacity=".14" />
          {cover(13, 14, 12)}{line(29, 16, 24)}{line(29, 21, 15, true)}{line(13, 29, 54, true)}
          <circle cx="35" cy="33" r="1.2" opacity=".6" /><circle cx="40" cy="33" r="1.2" opacity=".6" /><circle cx="45" cy="33" r="1.2" opacity=".6" />
        </>
      )}
      {layout === "large" && (
        <>
          <rect x="25" y="2" width="30" height="44" rx="3" opacity=".14" />
          {cover(30, 5, 20)}{line(30, 28, 16)}{line(30, 33, 20, true)}{line(30, 37, 14, true)}{line(30, 42, 20)}
        </>
      )}
    </svg>
  );
}

/** Draws where the cover, song, lyrics and controls sit. */
export function LayoutPreview({ layout }: { layout: WidgetLayout }) {
  const text = (x: number, y: number, w: number, faint = false) => (
    <rect x={x} y={y} width={w} height="3" rx="1.5" opacity={faint ? 0.35 : 0.8} />
  );
  return (
    <svg aria-hidden viewBox="0 0 80 48" className="h-12 w-full rounded-md bg-muted/60" fill="currentColor">
      {layout === "stage" && (
        <>
          <rect width="80" height="48" className="text-primary" fill="currentColor" opacity=".22" />
          <rect x="7" y="8" width="30" height="30" rx="3" className="text-primary" fill="currentColor" />
          {text(44, 13, 22, true)}{text(44, 22, 30)}{text(44, 31, 25, true)}
        </>
      )}
      {layout === "split-karaoke" && (
        <>
          <rect x="8" y="7" width="26" height="22" rx="3" className="text-primary" fill="currentColor" />
          {text(12, 33, 18)}
          <circle cx="21" cy="41" r="2.5" opacity=".6" />
          {text(44, 9, 26, true)}{text(44, 17, 28)}{text(44, 25, 22, true)}{text(44, 33, 26, true)}
        </>
      )}
      {layout === "classic-deck" && (
        <>
          <rect x="6" y="6" width="68" height="36" rx="4" opacity=".12" />
          <rect x="11" y="11" width="26" height="26" rx="3" className="text-primary" fill="currentColor" />
          {text(43, 14, 26)}{text(43, 21, 16, true)}
          <circle cx="49" cy="33" r="3" opacity=".6" /><circle cx="59" cy="33" r="3" opacity=".6" />
        </>
      )}
      {layout === "pill-player" && (
        <>
          <rect x="6" y="11" width="68" height="16" rx="8" opacity=".14" />
          <rect x="10" y="13" width="12" height="12" rx="3" className="text-primary" fill="currentColor" />
          {text(27, 15, 22)}{text(27, 21, 38, true)}
          <circle cx="66" cy="16.5" r="2" opacity=".6" />
          {text(20, 34, 40)}
        </>
      )}
      {layout === "big-art" && (
        <>
          <rect x="6" y="5" width="38" height="38" rx="4" className="text-primary" fill="currentColor" />
          {text(50, 15, 24)}{text(50, 22, 16, true)}{text(50, 33, 24, true)}
        </>
      )}
      {layout === "vinyl-card" && (
        <>
          <circle cx="26" cy="24" r="19" opacity=".75" />
          <circle cx="26" cy="24" r="8" className="text-primary" fill="currentColor" />
          <path d="M48 6 L44 20 L38 27" fill="none" stroke="currentColor" strokeWidth="2" />
          {text(54, 17, 20)}{text(54, 24, 14, true)}
        </>
      )}
    </svg>
  );
}

const SHAPES: Record<CoverShape, string> = { rounded: "18%", square: "0", squircle: "36%", circle: "50%", vinyl: "50%" };

export function ShapePreview({ shape }: { shape: CoverShape }) {
  return (
    <span aria-hidden className="flex h-7 w-7 items-center justify-center bg-primary" style={{ borderRadius: SHAPES[shape] }}>
      {shape === "vinyl" && <span className="h-2.5 w-2.5 rounded-full bg-background" />}
    </span>
  );
}
