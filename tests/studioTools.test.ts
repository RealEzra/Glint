import { expect, test } from "bun:test";
import { DEFAULT_RACK, DEFAULT_STUDIO, moveTool, placeTool, readStudio, type ToolId } from "../src/lib/studio/tools";

test("survives bad saved data", () => {
  for (const bad of [null, "", "{", "null", "7", "[]", '{"rack":"vu","vuReference":3,"sweepMs":"x","tapeLook":1,"scopeView":"z","tubes":"yes","padBeats":3,"padsRepeat":1,"padsOnBeat":null,"keysVoice":"tuba","keysOctave":9,"keysLevel":4,"keysFit":1,"keysArp":7,"keysArpBeats":"x","drumsStay":"x"}']) expect(readStudio(bad)).toEqual(DEFAULT_STUDIO);
  expect(readStudio('{"rack":["scope","toaster","scope",null,"vu"],"tapeLook":"boombox","vuReference":-18,"sweepMs":5,"scopeView":"xy","tubes":true,"padBeats":2,"padsRepeat":true,"padsBackwards":true,"padsOnBeat":false,"keysVoice":"organ","keysOctave":2,"keysLevel":0.25,"keysFit":true,"drumsStay":true}')).toEqual({
    ...DEFAULT_STUDIO,
    rack: ["scope", "vu"], tapeLook: "boombox", vuReference: -18, sweepMs: 5, scopeView: "xy", tubes: true, padBeats: 2, padsRepeat: true, padsBackwards: true, padsOnBeat: false, keysVoice: "organ", keysOctave: 2, keysLevel: 0.25, keysFit: true, drumsStay: true,
  });
  expect(readStudio('{"rack":[]}').rack).toEqual([]);
  expect([-12, 7, 13, 1.5, "2"].map((keysTranspose) => readStudio(JSON.stringify({ keysTranspose })).keysTranspose)).toEqual([-12, 7, 0, 0, 0]);
});

test("moves tools around", () => {
  const rack: ToolId[] = ["vu", "compressor", "scope", "tape"];
  expect(placeTool(rack, "tape", "vu", false)).toEqual(["tape", "vu", "compressor", "scope"]);
  expect(placeTool(rack, "vu", "scope", true)).toEqual(["compressor", "scope", "vu", "tape"]);
  expect(placeTool(rack, "vu", "vu", true)).toBe(rack);
  expect(placeTool(rack, "vu", "tempo", true)).toBe(rack);

  // The compressor is hidden, so one step goes past it
  const shown: ToolId[] = ["vu", "scope", "tape"];
  expect(moveTool(rack, shown, "vu", 1)).toEqual(["compressor", "scope", "vu", "tape"]);
  expect(moveTool(rack, shown, "scope", -1)).toEqual(["scope", "vu", "compressor", "tape"]);
  expect(moveTool(rack, shown, "vu", -1)).toBe(rack);
  expect(moveTool(rack, shown, "tape", 1)).toBe(rack);
  expect(new Set(DEFAULT_RACK).size).toBe(DEFAULT_RACK.length);
});
