/** The backups Glint makes by itself. They stay in the app's folder, next to the playlists, where the system doesn't clear them. */
import { invoke } from "@/lib/ipc";
import { version as appVersion } from "../../../package.json";
import { type Backup, backupContents, backupParts, parseBackup } from "@/lib/backup/backup";
import { mayReach } from "@/lib/dev/simulating";
import { collectBackup } from "@/lib/backup/backupFile";
import { readDeclined } from "@/lib/backup/declined";
import { isAndroidRuntime, isMainWindow, isTauriRuntime } from "@/lib/runtime";

export interface SavedBackup {
  name: string;
  createdAt: number;
  plays: number;
}

const DAY = 86_400_000;
const EVERY_MS = 7 * DAY;
/** How much crosses to Rust at once. More would be felt. */
const PART_LENGTH = 400_000;

/** Only the app itself has a folder, not the web player, the widget or the demo. */
export const makesOwnBackups = () => isMainWindow() || (isTauriRuntime() && isAndroidRuntime());

/**
 * What to do with the backups there are. The history only ever grows, and clearing it deletes them too, so one with
 * far more plays means that the history was lost. Then no new one may push it out.
 */
export function planBackup(saved: SavedBackup[], plays: number, now: number, declined = 0): "write" | "wait" | { lost: SavedBackup[] } {
  const lost = saved.filter((s) => plays < s.plays * 0.9 && s.createdAt > declined).sort((a, b) => b.createdAt - a.createdAt);
  if (lost.length > 0) return { lost };
  // One from the future was made while the clock was wrong
  return saved.some((s) => now - s.createdAt < EVERY_MS && s.createdAt < now + DAY) ? "wait" : "write";
}

const rest = () => new Promise((done) => setTimeout(done));

async function write() {
  const data = await collectBackup(true);
  if (backupContents(data).length === 0) return;
  const now = Date.now();
  let waiting = "";
  let first = true;
  const send = async () => {
    await invoke("write_backup", { part: waiting, first });
    waiting = "";
    first = false;
  };
  for (const part of backupParts(data, appVersion, now)) {
    waiting += part;
    if (waiting.length > PART_LENGTH) await send();
    else await rest();
  }
  await send();
  await invoke("finish_backup", { createdAt: now, plays: data.plays.length });
}

async function read(name: string): Promise<Backup> {
  let raw = "";
  for (let from: number | null = 0; from !== null; ) {
    const part: { text: string; next: number | null } = await invoke("read_backup", { name, from });
    raw += part.text;
    from = part.next;
  }
  return parseBackup(raw, appVersion);
}

let last: Promise<unknown> = Promise.resolve();
/** One at a time, since they share a file until it's finished. */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const mine = last.then(work, work);
  last = mine.catch(() => {});
  return mine;
}

/** Makes a backup when it's time. Returns one to bring back when the history was lost, and leaves all of them alone then. */
export async function lookAfterBackups(plays: number): Promise<Backup | null> {
  if (!makesOwnBackups() || !mayReach("backups")) return null;
  return inTurn(async () => {
    const plan = planBackup(await invoke<SavedBackup[]>("list_backups"), plays, Date.now(), readDeclined());
    if (plan === "write") await write();
    if (typeof plan === "string") return null;
    for (const { name } of plan.lost) {
      const backup = await read(name).catch((e) => console.warn(`Couldn't read ${name}:`, e));
      if (backup) return backup;
    }
    return null;
  });
}

/** For when a first one is needed now. Does nothing when there's one already. */
export const makeFirstBackup = (): Promise<void> =>
  inTurn(async () => {
    if ((await invoke<SavedBackup[]>("list_backups")).length === 0) await write();
  });

/** The ones there are, newest first. */
export const listOwnBackups = (): Promise<SavedBackup[]> => inTurn(() => invoke<SavedBackup[]>("list_backups"));

/** Throws an error that can be shown as it is. */
export const readOwnBackup = (name: string): Promise<Backup> => inTurn(() => read(name));

/** After the person cleared their history, it shouldn't live on in here. */
export async function startBackupsOver() {
  if (!makesOwnBackups()) return;
  await inTurn(async () => {
    await invoke("delete_backups");
    await write();
  });
}
