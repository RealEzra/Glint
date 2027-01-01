import { useCallback, useEffect } from "react";
import { create } from "zustand";
import { version as appVersion } from "../../package.json";
import { checkForAndroidUpdate, dismissUpdate, isCheckDue, isDismissed, knownUpdate, type UpdateChannel } from "@/lib/androidUpdates";
import { isAndroidRuntime } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";

const LOOK_EVERY_MS = 60 * 60 * 1000;

/** Goes up when something was found or dismissed, so the notice and Settings look again. */
const useChanges = create<{ count: number }>(() => ({ count: 0 }));
const changed = () => useChanges.setState((s) => ({ count: s.count + 1 }));

const currentChannel = (): UpdateChannel => (useAppStore.getState().enableDevUpdates ? "dev" : "stable");

/** The newer version, if there is one, and whether its notice was dismissed. */
export function useAndroidUpdate() {
  const channel = useAppStore((s): UpdateChannel => (s.enableDevUpdates ? "dev" : "stable"));
  useChanges((s) => s.count);
  const version = isAndroidRuntime() ? knownUpdate(channel, appVersion) : null;
  const dismiss = useCallback(() => {
    if (version) dismissUpdate(version);
    changed();
  }, [version]);
  /** Asks right away. Throws when GitHub can't be reached. */
  const check = useCallback(async (): Promise<string | null> => {
    const asked = currentChannel();
    try {
      await checkForAndroidUpdate(asked);
    } finally {
      changed();
    }
    return knownUpdate(asked, appVersion);
  }, []);
  return { version, dismissed: version !== null && isDismissed(version), dismiss, check };
}

/** Looks for a new version once a day while Glint is open. */
export function useAndroidUpdateChecks() {
  const devUpdates = useAppStore((s) => s.enableDevUpdates);
  useEffect(() => {
    if (!isAndroidRuntime()) return;
    let checking = false;
    const look = async () => {
      if (checking || document.hidden || !isCheckDue(currentChannel())) return;
      checking = true;
      // Being offline isn't worth a message. It tries again in an hour, or when Glint is opened again.
      await checkForAndroidUpdate(currentChannel()).catch(() => {});
      checking = false;
      changed();
    };
    const first = window.setTimeout(() => void look(), 3500);
    const timer = window.setInterval(() => void look(), LOOK_EVERY_MS);
    const onVisible = () => void look();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [devUpdates]);
}
