import { invoke as askNative } from "@tauri-apps/api/core";
import { listen as listenNative } from "@tauri-apps/api/event";
import { isDemoMode } from "@/lib/runtime";

const demo = () => import("@/lib/demo/demoDesktop");

/** Asks the native app. In the web demo, made-up answers come back instead, so visitors can try the same pages. */
export async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  return isDemoMode() ? (await demo()).answerDesktop<T>(command, args) : askNative<T>(command, args);
}

/** Hears from the native app, or from what stands in for it in the web demo. */
export async function listen<T>(event: string, heard: (event: { payload: T }) => void): Promise<() => void> {
  return isDemoMode() ? (await demo()).listenDesktop<T>(event, heard) : listenNative<T>(event, heard);
}
