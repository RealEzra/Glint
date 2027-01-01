/** An audio element or an audio context. Not every webview lets it pick a device, and TypeScript only knows half of them. */
type Outlet = (HTMLMediaElement | AudioContext) & { setSinkId?: (id: string) => Promise<void> };

/** What each outlet was told last. Changes wait for each other, so a newer choice can't be overtaken by an older one. */
const outlets = new Map<Outlet, { sink: string; busy: Promise<void> }>();
/** The device's id for the browser. Empty for the system's own choice. */
let sink = "";

function route(outlet: Outlet) {
  const now = outlets.get(outlet)!;
  if (now.sink === sink || !outlet.setSinkId) return;
  const to = (now.sink = sink);
  now.busy = now.busy.then(() => outlet.setSinkId!(to)).catch(() => {
    // It was unplugged a moment ago, or isn't quite there yet. The next look at the devices tries again.
    if (now.sink === to) now.sink = "?";
  });
}

/** Sends the outlet's sound to the device that songs come out of, from now on. Returns a function that forgets it. */
export function playThrough(outlet: Outlet): () => void {
  outlets.set(outlet, { sink: "", busy: Promise.resolve() });
  route(outlet);
  return () => void outlets.delete(outlet);
}

/** Sends everything Glint plays itself to one device. */
export function sendAllTo(id: string) {
  sink = id;
  for (const outlet of outlets.keys()) route(outlet);
}
