import { invoke } from "@tauri-apps/api/core";
import { Menu } from "@tauri-apps/api/menu";
import { MINI_LAYOUTS, MINI_OPACITY_OPTIONS, MINI_SIZES, type MiniSurface, type Size } from "@/lib/miniWidget";
import { isMiniWindow } from "@/lib/runtime";
import { shortcutLabel } from "@/lib/shortcuts";
import { SHAPE_LABELS } from "@/lib/coverShape";
import { UI_STYLE_OPTIONS, useAppStore, type CoverShape } from "@/store/appStore";

export type MenuEntry =
  | "separator"
  | { label: string; checked?: boolean; onSelect: () => void }
  | { label: string; items: MenuEntry[] };

/** The widget's right-click menu. Reads the settings when it's opened. */
export function buildMiniMenu(surface: MiniSurface, resize: (size: Size) => void, close: () => void): MenuEntry[] {
  const s = useAppStore.getState();
  const inOwnWindow = isMiniWindow();
  const choice = <T extends string>(id: T, label: string, current: T, onSelect: () => void): MenuEntry => ({
    label,
    checked: id === current,
    onSelect,
  });
  const sizes = MINI_SIZES[s.miniLayout];

  return [
    { label: "Layout", items: MINI_LAYOUTS.map((l) => choice(l.id, l.label, s.miniLayout, () => s.setMini({ miniLayout: l.id }))) },
    {
      label: "Size",
      items: [
        { label: "Small", onSelect: () => resize(sizes.small) },
        { label: "Medium", onSelect: () => resize(sizes.medium) },
        { label: "Large", onSelect: () => resize(sizes.large) },
      ],
    },
    {
      label: "Style",
      items: [
        choice("same", "Same as Glint", s.miniStyle, () => s.setMini({ miniStyle: "same" })),
        "separator",
        ...UI_STYLE_OPTIONS.map((o) => choice(o.id, o.label, s.miniStyle, () => s.setMini({ miniStyle: o.id }))),
      ],
    },
    {
      label: "Cover",
      items: [
        choice("same", "Same as Glint", s.miniShape, () => s.setMini({ miniShape: "same" })),
        "separator",
        ...(Object.keys(SHAPE_LABELS) as CoverShape[]).map((id) =>
          choice(id, SHAPE_LABELS[id], s.miniShape, () => s.setMini({ miniShape: id }))
        ),
      ],
    },
    ...(surface === "solid"
      ? []
      : [
          {
            label: "Background",
            items: MINI_OPACITY_OPTIONS.map((o) => choice(o.id, o.label, s.miniOpacity, () => s.setMini({ miniOpacity: o.id }))),
          },
        ]),
    "separator",
    ...(inOwnWindow
      ? ([
          { label: "Always on top", checked: s.miniOnTop, onSelect: () => s.setMini({ miniOnTop: !s.miniOnTop }) },
          { label: "Lock position and size", checked: s.miniLocked, onSelect: () => s.setMini({ miniLocked: !s.miniLocked }) },
          {
            label: `Click through (undo ${s.shortcutsOn && s.shortcuts.click_through ? `with ${shortcutLabel(s.shortcuts.click_through)}` : "from the tray icon"})`,
            checked: false,
            onSelect: () => void invoke("set_widget_click_through", { enabled: true }).catch(() => {}),
          },
          "separator",
          { label: "Open Glint", onSelect: () => void invoke("show_main_window").catch(() => {}) },
        ] satisfies MenuEntry[])
      : []),
    { label: "Close widget", onSelect: close },
  ];
}

type NativeItem = Exclude<NonNullable<NonNullable<Parameters<typeof Menu.new>[0]>["items"]>[number], { rid: number }>;

function toNative(entry: MenuEntry): NativeItem {
  if (entry === "separator") return { item: "Separator" };
  if ("items" in entry) return { text: entry.label, items: entry.items.map(toNative) };
  if (entry.checked === undefined) return { text: entry.label, action: entry.onSelect };
  return { text: entry.label, checked: entry.checked, action: entry.onSelect };
}

let lastMenu: Menu | null = null;

/** A system menu, because the widget's window is too small to hold one. */
export async function showNativeMenu(entries: MenuEntry[]): Promise<void> {
  void lastMenu?.close().catch(() => {});
  lastMenu = await Menu.new({ items: entries.map(toNative) });
  await lastMenu.popup();
}
