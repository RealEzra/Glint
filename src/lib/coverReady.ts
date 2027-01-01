/** Covers that were asked for lately. Holding on to the images keeps the browser from loading them again. */
const covers = new Map<string, { img: HTMLImageElement; ready: Promise<boolean> }>();
const MAX_KEPT = 12;

function load(img: HTMLImageElement, url: string): Promise<boolean> {
  const loaded = new Promise<boolean>((resolve) => {
    img.onload = () => resolve(true);
    img.onerror = () => resolve(false);
  });
  img.src = url;
  // Drawing a cover that isn't decoded yet leaves it blank for a moment
  return loaded.then((ok) => (ok && typeof img.decode === "function" ? img.decode().then(() => true, () => true) : ok));
}

/** Resolves once a cover can be drawn right away. False when it can't be loaded. */
export function coverReady(url: string): Promise<boolean> {
  const known = covers.get(url);
  if (known) {
    covers.delete(url);
    covers.set(url, known);
    return known.ready;
  }
  const img = new Image();
  const ready = load(img, url).then((ok) => {
    // It may work the next time
    if (!ok) covers.delete(url);
    return ok;
  });
  covers.set(url, { img, ready });
  if (covers.size > MAX_KEPT) covers.delete(covers.keys().next().value!);
  return ready;
}
