import { getAndroidBridge } from "@/lib/runtime";
import type { JamSocket } from "./connection";

/** Not from 1, because a connection from before the page was loaded again may still say something. */
let nextId = Math.floor(Math.random() * 1_000_000_000);

/** Android's own connection to a Jam, which goes on with the screen off. Null where the page has to connect by itself. */
export function openAndroidSocket(code: string): JamSocket | null {
  const bridge = getAndroidBridge();
  if (!bridge?.openJamSocket) return null;
  const id = nextId++;
  const socket: JamSocket = {
    onopen: null,
    onmessage: null,
    onclose: null,
    send: (text) => bridge.sendJamSocket?.(id, text),
    close: () => {
      window.removeEventListener("glint-jam-socket", hear);
      bridge.closeJamSocket?.(id);
    },
  };
  const hear = (e: Event) => {
    const { detail } = e as CustomEvent<{ id: number; type: "open" | "message" | "close"; data?: string; code?: number }>;
    if (detail.id !== id) return;
    if (detail.type === "open") socket.onopen?.();
    else if (detail.type === "message") socket.onmessage?.({ data: detail.data });
    else {
      window.removeEventListener("glint-jam-socket", hear);
      socket.onclose?.({ code: detail.code ?? 1006 });
    }
  };
  window.addEventListener("glint-jam-socket", hear);
  bridge.openJamSocket(id, code);
  return socket;
}
