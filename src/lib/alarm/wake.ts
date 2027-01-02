/** What the computer's power plan says about waking up for the alarm. */
export interface WakeInfo {
  /** Null on a system where an app can't wake the computer. */
  pluggedIn: boolean | null;
  /** Null without a battery. */
  onBattery: boolean | null;
}

const HOW = "Turn on “Allow wake timers” under Sleep in Windows' power options";

/** What the alarm's window says about a sleeping computer. */
export function wakeNote({ pluggedIn, onBattery }: WakeInfo): { title: string; text: string; canChange: boolean } {
  if (pluggedIn === null) return { title: "Glint can't wake a sleeping computer.", text: "Keep it on at night and Glint open, which also works in the tray.", canChange: false };
  if (!pluggedIn) return { title: "Windows doesn't let Glint wake this computer.", text: `${HOW}, or keep the computer on at night.`, canChange: true };
  const wakes = "Keep Glint open, which also works in the tray, and don't shut the computer down.";
  if (onBattery === false) return { title: "Your computer can sleep while it's plugged in, and wakes up for the alarm.", text: `On battery it doesn't. ${HOW} to change that. ${wakes}`, canChange: true };
  return { title: "Your computer can sleep, and wakes up for the alarm.", text: wakes, canChange: false };
}
