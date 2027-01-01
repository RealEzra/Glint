import { shrinkImage } from "@/lib/local/covers";

/** Sharp enough for the usual players. */
const SIZE = 640;
/** Covers with fewer characters than this stay as they are, which is most of them. */
const LARGE = 150_000;

/** Unlike with an `Image`, the browser doesn't keep the large picture for later. */
async function shrinkOnce(url: string, size: number, quality: number): Promise<string | null> {
  try {
    const bytes = Uint8Array.from(atob(url.slice(url.indexOf(",") + 1)), (c) => c.charCodeAt(0));
    const picture = await createImageBitmap(new Blob([bytes]));
    const scale = Math.min(1, size / Math.max(picture.width, picture.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(picture.width * scale));
    canvas.height = Math.max(1, Math.round(picture.height * scale));
    const ctx = canvas.getContext("2d");
    if (ctx) ctx.imageSmoothingQuality = "high";
    ctx?.drawImage(picture, 0, 0, canvas.width, canvas.height);
    picture.close();
    return ctx && canvas.toDataURL("image/jpeg", quality);
  } catch {
    return shrinkImage(url, size, quality);
  }
}

/** The playing song's cover. `small` is undefined until it's made. */
let current: { full: string; small?: string } | null = null;

/**
 * A smaller version of a cover from another app, which can be megabytes. Many parts of Glint hold on to covers, some
 * for hundreds of songs. While the small one is being made this is null, and `onReady` gets it later unless there's
 * another cover by then.
 */
export function smallCover(full: string | null, onReady: (small: string) => void, shrink = shrinkOnce): string | null {
  if (!full || full.length < LARGE || !full.startsWith("data:")) {
    current = null;
    return full;
  }
  if (current?.full === full) return current.small ?? null;
  const mine: NonNullable<typeof current> = { full };
  current = mine;
  void shrink(full, SIZE, 0.85).then((small) => {
    if (current !== mine) return;
    // Small pictures with much detail can get larger
    mine.small = small && small.length < full.length ? small : full;
    onReady(mine.small);
  });
  return null;
}

/** The original of the playing song's cover, for large players. */
export const fullCover = (small: string): string | null => (current?.small === small ? current.full : null);
