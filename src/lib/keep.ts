import { useMessageStore } from "@/store/messageStore";

/** Whether something couldn't be saved because there's no room left. */
export const isFull = (e: unknown) => e instanceof Error && e.name === "QuotaExceededError";

let told = false;

/**
 * Keeps something for the next start, or takes it away with null. When there's no room left, the person hears it once,
 * since the same thing would happen with every change after that. Returns whether it worked.
 */
export function keep(key: string, value: string | null): boolean {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    return true;
  } catch (e) {
    if (isFull(e) && !told) {
      told = true;
      useMessageStore.getState().showError("Glint has no room left to save changes, so new ones are gone after a restart. Save a backup in Settings to keep what you have now.");
    }
    return false;
  }
}
