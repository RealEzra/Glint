import { invoke } from "@tauri-apps/api/core";
import { getAndroidBridge, isMainWindow } from "@/lib/runtime";

/** The app and the Android bridge only take text, so pictures go there as base64. */
function toBase64(image: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(image);
  });
}

/** Not every browser can share, and some share only text. */
export function canShareImages(): boolean {
  try {
    return navigator.canShare?.({ files: [new File([], "card.png", { type: "image/png" })] }) ?? false;
  } catch {
    return false;
  }
}

/** Opens the system's share window with a PNG picture. */
export async function shareImage(name: string, image: Blob): Promise<void> {
  try {
    await navigator.share({ files: [new File([image], name, { type: "image/png" })] });
  } catch (err) {
    // Closing the share window isn't a problem
    if ((err as Error).name !== "AbortError") throw err;
  }
}

/** Asks where to save a text file or a PNG picture. False when the person closed that window. */
export async function saveFile(name: string, data: string | Blob): Promise<boolean> {
  const bridge = getAndroidBridge();
  const contents = typeof data === "string" || !(bridge || isMainWindow()) ? data : await toBase64(data);
  if (isMainWindow()) return invoke<boolean>("save_file", { name, contents });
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
      bridge.saveFile!(name, contents as string);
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
