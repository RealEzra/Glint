/** The mini widget's layouts, sizes and settings, shared by the widget, its menu and the Settings page. */
export type MiniLayout = "bar" | "card" | "large";
export type MiniOpacity = "auto" | "clear" | "medium" | "solid";
/** What's behind the widget: nothing see-through, the bare desktop, or the desktop blurred by the system. */
export type MiniSurface = "solid" | "clear" | "blur";
export type Size = readonly [width: number, height: number];

export const MINI_LAYOUTS: { id: MiniLayout; label: string; desc: string }[] = [
  { id: "bar", label: "Bar", desc: "One thin row" },
  { id: "card", label: "Card", desc: "Cover, song, and controls" },
  { id: "large", label: "Large", desc: "Big cover with several lines of lyrics" },
];

/** The sizes in the widget's menu. Medium is where each layout starts, as in `src-tauri/src/widget.rs`. */
export const MINI_SIZES: Record<MiniLayout, { small: Size; medium: Size; large: Size }> = {
  bar: { small: [320, 60], medium: [420, 68], large: [560, 84] },
  card: { small: [340, 140], medium: [430, 168], large: [560, 220] },
  large: { small: [290, 420], medium: [340, 500], large: [440, 660] },
};

export const MINI_OPACITY_OPTIONS: { id: MiniOpacity; label: string }[] = [
  { id: "auto", label: "Automatic" },
  { id: "clear", label: "Clear" },
  { id: "medium", label: "Medium" },
  { id: "solid", label: "Solid" },
];

/** How solid the widget's background is, from 0 to 1. Text and buttons are always solid. */
export function miniBackgroundOpacity(choice: MiniOpacity, surface: MiniSurface): number {
  if (surface === "solid") return 1;
  // Without a blur, anything behind the widget makes the text harder to read
  if (choice === "auto") return surface === "blur" ? 0.55 : 0.88;
  return { clear: 0.4, medium: 0.7, solid: 1 }[choice];
}
