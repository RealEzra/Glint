import { create } from "zustand";
import { devEnabled } from "@/lib/dev/devState";
import { keep } from "@/lib/keep";

const KEY = "glint_dev_panel";

interface DevPanelStore {
  open: boolean;
  setOpen: (open: boolean) => void;
}

/** Whether the dev tools show at the side. After a restart, such as to switch the data, they're where they were. */
export const useDevPanel = create<DevPanelStore>((set) => ({
  open: devEnabled() && savedOpen(),
  setOpen: (open) => {
    if (!devEnabled()) return;
    set({ open });
    keep(KEY, open ? "open" : null);
  },
}));

function savedOpen() {
  try {
    return localStorage.getItem(KEY) === "open";
  } catch {
    return false;
  }
}
