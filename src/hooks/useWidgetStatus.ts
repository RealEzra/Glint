import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { isMainWindow } from "@/lib/runtime";

interface WidgetStatus {
  open: boolean;
  /** Clicks go to what's behind the widget, so its own menu can't be opened. */
  clickThrough: boolean;
}

/** Whether the mini widget is open, also when the tray, a shortcut or the widget itself changed it. */
export function useWidgetStatus(): WidgetStatus {
  const [status, setStatus] = useState<WidgetStatus>({ open: false, clickThrough: false });
  useEffect(() => {
    if (!isMainWindow()) return;
    let current = true;
    // News is newer than the first answer
    let told = false;
    const pending = listen<WidgetStatus>("glint-widget-status", (e) => {
      told = true;
      if (current) setStatus(e.payload);
    });
    void pending
      .then(() => invoke<WidgetStatus | null>("get_widget_status"))
      .then((first) => {
        if (current && first && !told) setStatus(first);
      })
      .catch(() => {});
    return () => {
      current = false;
      void pending.then((stop) => stop()).catch(() => {});
    };
  }, []);
  return status;
}
