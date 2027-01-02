import { expect, test } from "bun:test";
import { wakeNote } from "../src/lib/alarm/wake";

test("the alarm only promises to wake a computer that lets it", () => {
  const note = (pluggedIn: boolean | null, onBattery: boolean | null) => wakeNote({ pluggedIn, onBattery });
  expect(note(null, null)).toMatchObject({ title: "Glint can't wake a sleeping computer.", canChange: false });
  expect(note(false, null)).toMatchObject({ title: "Windows doesn't let Glint wake this computer.", canChange: true });
  expect(note(true, false)).toMatchObject({ canChange: true });
  expect(note(true, false).text).toContain("On battery it doesn't.");
  for (const battery of [null, true]) expect(note(true, battery)).toMatchObject({ title: "Your computer can sleep, and wakes up for the alarm.", canChange: false });
});
