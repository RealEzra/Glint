import { invoke } from "@tauri-apps/api/core";
import { getAndroidBridge, isMainWindow } from "@/lib/runtime";

/** Asks where to save a text file. False when the person closed that window. */
export async function saveFile(name: string, contents: string): Promise<boolean> {
  if (isMainWindow()) return invoke<boolean>("save_file", { name, contents });
  const bridge = getAndroidBridge();
  if (bridge) {
    if (!bridge.saveFile) throw new Error("Update Glint to save files on this phone.");
    return new Promise((resolve, reject) => {
      // No time limit, since choosing a folder can take a while
      const onSaved = (e: Event) => {
        const result = (e as CustomEvent<{ result: string }>).detail.result;
        if (result === "error") reject(new Error("Android couldn't save the file. Try another folder."));
        else resolve(result === "saved");
      };
      window.addEventListener("glint-file-saved", onSaved, { once: true });
      bridge.saveFile!(name, contents);
    });
  }
  const url = URL.createObjectURL(new Blob([contents], { type: "application/octet-stream" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}
