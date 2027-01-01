/** Keys that work in Glint's window. The window that lists them and the code that runs them both read this. */
export const PLAYER_KEYS = [
  { id: "play", key: " ", label: "Space", name: "Play or pause", web: true },
  { id: "back", key: "ArrowLeft", label: "←", name: "Back 5 seconds", web: true },
  { id: "forward", key: "ArrowRight", label: "→", name: "Forward 5 seconds", web: true },
  { id: "mute", key: "m", label: "M", name: "Mute or unmute", web: true },
  { id: "lyrics", key: "l", label: "L", name: "Open or close Karaoke, with the lyrics", web: false },
  { id: "ambient", key: "f", label: "F", name: "Open or close the Ambient player", web: false },
  { id: "search", key: "k", mod: "main", label: "K", name: "Search songs, pages and settings", web: false },
  { id: "pageBack", key: "ArrowLeft", mod: "alt", label: "←", name: "Go back a page", web: false },
  { id: "pageForward", key: "ArrowRight", mod: "alt", label: "→", name: "Go forward a page", web: false },
  { id: "help", key: "?", label: "?", name: "Show all shortcuts", web: true },
] as const;

/** Held with a key: Alt, or Ctrl, which is ⌘ on a Mac. */
export type KeyMod = "main" | "alt";

interface ListedKey {
  key: string;
  label: string;
  mod?: KeyMod;
}

/** How a key is written, such as "Ctrl+K" or "⌘K". */
export function keyLabel({ label, mod }: Pick<ListedKey, "label" | "mod">, mac: boolean): string {
  if (!mod) return label;
  if (mac) return `${mod === "alt" ? "⌥" : "⌘"}${label}`;
  return `${mod === "alt" ? "Alt" : "Ctrl"}+${label}`;
}

/** Keys for the mini widget, after clicking it. */
export const WIDGET_KEYS = [
  { id: "play", key: " ", label: "Space", name: "Play or pause" },
  { id: "back", key: "ArrowLeft", label: "←", name: "Back 5 seconds" },
  { id: "forward", key: "ArrowRight", label: "→", name: "Forward 5 seconds" },
  { id: "louder", key: "ArrowUp", label: "↑", name: "Volume up" },
  { id: "quieter", key: "ArrowDown", label: "↓", name: "Volume down" },
] as const;

/** The player keys that work here. The web player has no Karaoke page and is always in the Ambient player. */
export const playerKeys = (webPlayer: boolean) => PLAYER_KEYS.filter((k) => k.web || !webPlayer);

const sameKey = (key: string, pressed: string) => key === (pressed.length === 1 ? pressed.toLowerCase() : pressed);

/** What a key press does on its own, from one of the lists above. */
export const keyAction = <T extends { id: string; key: string; mod?: KeyMod }>(keys: readonly T[], pressed: string): T["id"] | undefined =>
  keys.find((k) => !k.mod && sameKey(k.key, pressed))?.id;

type Pressed = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "defaultPrevented">;

/** The same for a key pressed with Ctrl, ⌘ or Alt. AltGr counts as both Ctrl and Alt, so it never matches. */
export function comboAction<T extends { id: string; key: string; mod?: KeyMod }>(keys: readonly T[], e: Pressed, mac: boolean): T["id"] | undefined {
  if (e.defaultPrevented || e.shiftKey) return undefined;
  const main = mac ? e.metaKey : e.ctrlKey;
  const other = mac ? e.ctrlKey : e.metaKey;
  if (other || main === e.altKey) return undefined;
  const mod: KeyMod = main ? "main" : "alt";
  return keys.find((k) => k.mod === mod && sameKey(k.key, e.key))?.id;
}

const CONTROLS = "button, summary, [role='button']";

/** The focused element, unless it got focus from a click. */
let reachedByKeyboard: EventTarget | null = null;

/** Has to look when focus moves, because any later key press makes a clicked button match too. */
export function noteFocus(target: EventTarget | null) {
  reachedByKeyboard = (target as HTMLElement | null)?.matches?.(":focus-visible") ? target : null;
}

if (typeof document !== "undefined") document.addEventListener("focusin", (e) => noteFocus(e.target), true);

const TEXT_FIELDS = "input, textarea, select";
/** Focus stays inside these while they're open. The Ambient player is a page of its own, and the player's panels have no data-state. */
const COVERS = "[role='menu'], [role='dialog'][data-state]:not(.ambient-shell)";
/** Controls that use the left and right arrows themselves. */
const ARROW_CONTROLS =
  "[role='slider'], [role='tab'], [role='tablist'], [role='menubar'], [role='listbox'], [role='option'], [role='combobox'], [role='radio'], [role='radiogroup'], [role='spinbutton'], [role='grid'], [role='tree'], audio, video";

export function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return Boolean(el?.closest && (el.isContentEditable || el.closest(TEXT_FIELDS)));
}

/** Whether a dialog or menu is open over the page. Focus can be outside of it, so this looks for one. */
export const isCovered = (): boolean =>
  document.querySelector("[role='dialog'][data-state='open']:not(.ambient-shell), [role='menu'][data-state='open']") !== null;

/**
 * Whether a single-key player shortcut should leave this key alone, because someone is typing,
 * a menu or dialog is open, or the key presses the focused control.
 */
export function isKeyTaken(e: KeyboardEvent): boolean {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return true;
  const target = e.target as HTMLElement | null;
  // Not an element when nothing has focus
  if (!target?.closest) return false;
  if (isTyping(target) || target.closest(COVERS)) return true;
  if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && target.closest(ARROW_CONTROLS)) return true;
  return pressesControl(e);
}

/** Whether Space or Enter presses the focused control. */
export function pressesControl(e: Pick<KeyboardEvent, "key" | "target">): boolean {
  if (e.key !== " " && e.key !== "Enter") return false;
  const target = e.target as HTMLElement;
  // A clicked button keeps focus, but Space should still play or pause after that
  const control = target.closest(e.key === "Enter" ? `${CONTROLS}, a[href]` : CONTROLS);
  return control !== null && control === reachedByKeyboard;
}
