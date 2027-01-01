/** Where Unmute goes when nobody knows how loud it was. Quiet, so it never startles anyone. */
export const UNMUTE_VOLUME = 30;

interface Volume {
  volumePercent: number;
  volumeKnown: boolean;
  previousVolume: number;
}

/**
 * What the computer's volume changes on this device, or null for nothing.
 * An answer to a question from before `changedUntil` may still have the volume from before someone moved the slider here.
 */
export function followVolume(now: Volume, computer: unknown, askedAt: number, changedUntil: number): Partial<Volume> | null {
  if (typeof computer !== "number" || !Number.isFinite(computer) || askedAt < changedUntil) return null;
  const volumePercent = Math.max(0, Math.min(100, Math.round(computer)));
  if (now.volumeKnown && now.volumePercent === volumePercent) return null;
  return { volumePercent, volumeKnown: true, ...(volumePercent > 0 ? { previousVolume: volumePercent } : {}) };
}
