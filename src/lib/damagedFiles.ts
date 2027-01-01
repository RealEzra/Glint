import { invoke } from "@tauri-apps/api/core";
import { useMessageStore } from "@/store/messageStore";

/** What each saved file holds, for people who never see the files. */
const HOLDS: Record<string, string> = {
  "library.json": "Your list of music folders",
  "lights.json": "Your lights",
  "music-server.json": "Your music server login",
  "paired-devices.json": "Your list of paired devices",
  "playlists.json": "Your playlists and favorites",
  "queue.json": "The queue from last time",
  "stream-tools.json": "Your stream tools settings",
};

/** Says which saved things were lost, and what the damaged copies are called. Null when nothing was. */
export function damagedText(files: { name: string; copy: string }[]): string | null {
  if (files.length === 0) return null;
  const copies = files.map((f) => f.copy).join(", ");
  if (files.length > 1) return `Some saved files were damaged, so Glint started new ones. It kept the old ones in its data folder: ${copies}.`;
  return `${HOLDS[files[0].name] ?? "A saved file"} couldn't be read because the file is damaged, so Glint started a new one. It kept the old one in its data folder as ${copies}.`;
}

/** Tells the person when Glint had to start a saved file over. */
export async function reportDamagedFiles() {
  const text = damagedText(await invoke<{ name: string; copy: string }[]>("take_damaged_files"));
  if (text) useMessageStore.getState().showError(text);
}
