import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "@/lib/runtime";

/** "video" works in most browsers based on Chrome, but there's no way to check. */
export type KeptAwake = "yes" | "video" | "no";

/**
 * Browsers keep the screen on while a video plays. This one is empty and see-through, and only needed because
 * the proper way isn't there on plain http addresses. It has to cover the screen, since small videos don't count.
 */
function playEmptyVideo(): (() => void) | null {
  const canvas = document.createElement("canvas");
  if (!canvas.captureStream) return null;
  canvas.width = canvas.height = 2;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const draw = () => {
    ctx.fillStyle = ctx.fillStyle === "#000000" ? "#010101" : "#000000";
    ctx.fillRect(0, 0, 2, 2);
  };
  draw();
  const stream = canvas.captureStream(1);
  const timer = window.setInterval(draw, 1000);
  const video = document.createElement("video");
  Object.assign(video, { muted: true, playsInline: true, srcObject: stream });
  video.setAttribute("aria-hidden", "true");
  video.dataset.keepAwake = "";
  video.style.cssText = "position:fixed;inset:0;width:100%;height:100%;opacity:0;pointer-events:none";
  document.body.append(video);
  const play = () => void video.play().catch(() => {});
  // Browsers pause videos in the background
  const onReturn = () => !document.hidden && play();
  play();
  document.addEventListener("visibilitychange", onReturn);
  return () => {
    document.removeEventListener("visibilitychange", onReturn);
    window.clearInterval(timer);
    stream.getTracks().forEach((t) => t.stop());
    video.remove();
  };
}

let kept: KeptAwake = "no";
/** Everyone who wants the screen on, and whether the empty video is fine for them. */
const users = new Map<(kept: KeptAwake) => void, boolean>();
let hold: { tryAgain: () => void; stop: () => void } | null = null;

function setKept(next: KeptAwake) {
  kept = next;
  for (const show of users.keys()) show(next);
}

let calls: Promise<boolean> = Promise.resolve(false);

/** One call after the other, so a late "on" can't come after the "off" that was meant to end it. */
function setNative(awake: boolean): Promise<boolean> {
  calls = calls.then(() => invoke<boolean>("set_tv_awake", { awake }).catch(() => false));
  return calls;
}

/** Holds the screen on in the best way this browser has, until it's stopped. */
function holdAwake(): NonNullable<typeof hold> {
  let stopped = false;
  let native = false;
  let lock: WakeLockSentinel | null = null;
  let stopVideo: (() => void) | null = null;

  const letGo = () => {
    if (native) void setNative(false);
    native = false;
  };
  const keep = async () => {
    if (stopped || document.hidden || native || (lock && !lock.released)) return;
    if (isTauriRuntime()) {
      native = true;
      const works = await setNative(true);
      if (stopped || !native) return;
      if (works) return setKept("yes");
      native = false;
    }
    try {
      // Not there at all on plain http, whatever its type says
      const next = await navigator.wakeLock.request("screen");
      if (stopped) return void next.release();
      lock = next;
      setKept("yes");
    } catch {
      if (stopped || stopVideo || ![...users.values()].includes(true)) return;
      stopVideo = playEmptyVideo();
      setKept(stopVideo ? "video" : "no");
    }
  };
  void keep();
  // The browser lets go of its lock whenever the page is hidden, and the native one should do the same
  const onVisibility = () => {
    if (document.hidden) letGo();
    else void keep();
  };
  document.addEventListener("visibilitychange", onVisibility);
  return {
    tryAgain: () => void keep(),
    stop: () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisibility);
      void lock?.release().catch(() => {});
      stopVideo?.();
      letGo();
      setKept("no");
    },
  };
}

/**
 * Keeps the screen on while `on` is true. Everyone who wants that shares one lock, and the last one lets go of it.
 * Without `video`, browsers that only stay awake for a video are left alone.
 */
export function useKeepAwake(on: boolean, video = true): KeptAwake {
  const [shown, setShown] = useState<KeptAwake>("no");

  useEffect(() => {
    if (!on) return;
    users.set(setShown, video);
    if (hold) hold.tryAgain();
    else hold = holdAwake();
    setShown(kept);
    return () => {
      users.delete(setShown);
      setShown("no");
      if (users.size > 0) return;
      hold?.stop();
      hold = null;
    };
  }, [on, video]);

  return shown;
}
