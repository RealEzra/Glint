/** Keyboard shortcuts that work while other apps are in front. */

export const SHORTCUT_ACTIONS = [
  { id: "toggle_play", name: "Play or pause" },
  { id: "next", name: "Next song" },
  { id: "previous", name: "Previous song" },
  { id: "widget", name: "Open or close the mini widget" },
  { id: "click_through", name: "Click through the mini widget" },
] as const;

export type ShortcutAction = (typeof SHORTCUT_ACTIONS)[number]["id"];
/** Keys for each action, such as "Ctrl+Alt+KeyP". Empty means none. */
export type Shortcuts = Record<ShortcutAction, string>;

// Ctrl+Shift with an arrow selects text in most apps, so these stay clear of it
export const DEFAULT_SHORTCUTS: Shortcuts = {
  toggle_play: "Ctrl+Alt+KeyP",
  next: "Ctrl+Alt+ArrowRight",
  previous: "Ctrl+Alt+ArrowLeft",
  widget: "Ctrl+Alt+KeyG",
  click_through: "Ctrl+Alt+KeyK",
};

const KEYS =
  /^(Key[A-Z]|Digit\d|Numpad(\d|Add|Subtract|Multiply|Divide|Decimal)|Arrow(Up|Down|Left|Right)|F([1-9]|1\d|2[0-4])|Space|Comma|Period|Slash|Backslash|Semicolon|Quote|BracketLeft|BracketRight|Minus|Equal|Backquote|Home|End|PageUp|PageDown|Insert|Delete)$/;

type KeyPress = Pick<KeyboardEvent, "code" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">;

/** The shortcut for a key press, or null if it couldn't be one. Plain letters are left alone, since people type those. */
export function shortcutFromEvent(e: KeyPress): string | null {
  if (!KEYS.test(e.code)) return null;
  if (!e.ctrlKey && !e.altKey && !e.metaKey && !/^F\d/.test(e.code)) return null;
  return [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Super", e.code].filter(Boolean).join("+");
}

const SYMBOLS: Record<string, string> = {
  ArrowRight: "→", ArrowLeft: "←", ArrowUp: "↑", ArrowDown: "↓", Comma: ",", Period: ".", Slash: "/", Backslash: "\\",
  Semicolon: ";", Quote: "'", BracketLeft: "[", BracketRight: "]", Minus: "-", Equal: "=", Backquote: "`",
};

const MAC_SYMBOLS: Record<string, string> = { Ctrl: "⌃", Alt: "⌥", Shift: "⇧", Super: "⌘" };

/** The keys as people know them: Ctrl+Alt+P, or ⌃⌥P on a Mac. */
export function shortcutLabel(keys: string, mac = false): string {
  const names = keys.split("+").map((k) => (mac && MAC_SYMBOLS[k]) || (SYMBOLS[k] ?? k.replace(/^(Key|Digit)/, "")));
  return names.join(mac ? "" : "+");
}

/** Fills in anything missing from saved shortcuts. */
export function readShortcuts(saved: unknown): Shortcuts {
  const result = { ...DEFAULT_SHORTCUTS };
  for (const { id } of SHORTCUT_ACTIONS) {
    const keys = (saved as Partial<Shortcuts> | undefined)?.[id];
    if (typeof keys === "string") result[id] = keys;
  }
  return result;
}
