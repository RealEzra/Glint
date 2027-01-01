import { devEnabled } from "@/lib/dev/devState";
import { invoke as askNative, listen as listenNative, noted, noteEvent, remember } from "@/lib/ipc";
import { isDemoMode } from "@/lib/runtime";

const demo = () => import("@/lib/demo/demoDesktop");

/** Asks the native app. In the web demo, made-up answers come back instead, so visitors can try the same pages. */
export async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!isDemoMode()) return askNative<T>(command, args);
  const { answerDesktop } = await demo();
  const ask = async () => answerDesktop<T>(command, args);
  return devEnabled() ? noted(command, args, ask) : ask();
}

/** Hears from the native app, or from what stands in for it in the web demo. */
export async function listen<T>(event: string, heard: (event: { payload: T }) => void): Promise<() => void> {
  if (!isDemoMode()) return listenNative<T>(event, heard);
  const { listenDesktop } = await demo();
  if (!devEnabled()) return listenDesktop<T>(event, heard);
  const off = await listenDesktop<T>(event, (e) => {
    noteEvent(event, e.payload);
    heard(e);
  });
  const forget = remember(event, heard);
  return () => {
    forget();
    off();
  };
}
