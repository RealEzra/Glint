import { describe, expect, test } from "bun:test";
import { VolumeHold } from "../src/lib/soloist/volumeHold";

/** A Soloist that ignores the first `ignore` attempts to turn the volume back up. */
function setup(ignore = 0, volume = 40) {
  const s = { volume, connected: true, saved: null as number | null, ignore };
  const hold = new VolumeHold({
    retryMs: 5,
    save: (v) => (s.saved = v),
    load: () => s.saved,
    send: (command, extra) => {
      if (!s.connected) return false;
      if (command === "set_volume") {
        const v = extra!.volume as number;
        if (v > 0 && s.ignore > 0) s.ignore--;
        else s.volume = v;
      }
      queueMicrotask(() => hold.handleReport(s.volume));
      return true;
    },
  });
  return { s, hold, wait: () => new Promise((r) => setTimeout(r, 120)) };
}

describe("VolumeHold", () => {
  test("restores the volume and forgets it", async () => {
    const { s, hold, wait } = setup();
    hold.hold(40);
    expect(s.volume).toBe(0);
    hold.release();
    await wait();
    expect(s).toMatchObject({ volume: 40, saved: null });
  });

  test("keeps trying when Spotify ignores the restore", async () => {
    const { s, hold, wait } = setup(4);
    hold.hold(40);
    hold.release();
    await wait();
    expect(s).toMatchObject({ volume: 40, saved: null });
  });

  test("muting again before the restore is confirmed keeps the real volume", async () => {
    const { s, hold, wait } = setup(1);
    hold.hold(40);
    hold.release();
    hold.hold(0);
    hold.release();
    await wait();
    expect(s.volume).toBe(40);
  });

  test("a lost connection is finished on reconnect", async () => {
    const { s, hold, wait } = setup();
    hold.hold(40);
    s.connected = false;
    hold.release();
    expect(s).toMatchObject({ volume: 0, saved: 40 });
    s.connected = true;
    hold.resume();
    await wait();
    expect(s).toMatchObject({ volume: 40, saved: null });
  });

  test("a volume picked while muted is used, and muted reports are ignored", async () => {
    const { s, hold, wait } = setup();
    hold.hold(40);
    expect(hold.handleReport(0)).toBe(true);
    expect(hold.setVolume(70)).toBe(true);
    hold.release();
    expect(hold.handleReport(0)).toBe(true);
    expect(hold.handleReport(70)).toBe(false);
    await wait();
    expect(s.volume).toBe(70);
    expect(hold.setVolume(50)).toBe(false);
    expect(hold.handleReport(0)).toBe(false);
  });
});
