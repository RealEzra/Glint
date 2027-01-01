import { expect, test } from "bun:test";
import { LOOK_USUAL } from "../src/lib/looks";
import { readTvLook, splitForTv, type TvLook, withTvLook } from "../src/lib/tvLook";
import type { AppPrefs, CustomVisualizerPreset } from "../src/store/appStore";

const visualizer = (id: string, name: string) => ({ id, name, layers: [{ id: "a", type: "bars", enabled: true }] }) as unknown as CustomVisualizerPreset;
const glint = { ...LOOK_USUAL, tv: { layout: "cover" }, customVisualizers: [visualizer("mine", "Mine"), visualizer("other", "Other")], activeCustomVisualizerId: "mine" } as unknown as AppPrefs;
const saved = (look: TvLook | null) => readTvLook(JSON.stringify(look));

test("the TV window looks like Glint until something is changed there", () => {
  for (const nothing of [null, "", "{", "null", "3", '{"settings":null}']) expect(readTvLook(nothing)).toBeNull();
  expect(withTvLook(glint, null)).toBe(glint);
});

test("a look chosen in the TV window stays out of Glint's own settings", () => {
  const { look, rest } = splitForTv({ uiStyle: "swiss", tv: { ...glint.tv, layout: "lyrics" } }, null, glint.customVisualizers);
  expect(rest).toEqual({ tv: { ...glint.tv, layout: "lyrics" } });
  // Everything that wasn't changed there still follows Glint
  expect(withTvLook({ ...glint, theme: "light" }, saved(look))).toMatchObject({ uiStyle: "swiss", theme: "light" });
  const more = splitForTv({ backgroundEffect: "rings" }, look, glint.customVisualizers);
  expect([more.look?.settings, more.rest]).toEqual([{ uiStyle: "swiss", backgroundEffect: "rings" }, {}]);
  // Other settings leave the look alone
  expect(splitForTv({ tv: glint.tv }, look, glint.customVisualizers).look).toBe(look);
});

test("a look's visualizer is only added in the TV window", () => {
  const brought = splitForTv({ backgroundEffect: "custom", customVisualizers: [...glint.customVisualizers, visualizer("new", "New")], activeCustomVisualizerId: "new" }, null, glint.customVisualizers);
  expect(brought.rest).toEqual({});
  const shown = withTvLook(glint, saved(brought.look));
  expect(shown.customVisualizers.map((v) => v.name)).toEqual(["Mine", "Other", "New"]);
  expect(shown.customVisualizers.find((v) => v.id === shown.activeCustomVisualizerId)?.name).toBe("New");
  // One that Glint already has comes without the list
  const known = splitForTv({ backgroundEffect: "custom", activeCustomVisualizerId: "other" }, brought.look, shown.customVisualizers);
  expect(withTvLook(glint, saved(known.look)).customVisualizers.map((v) => v.name)).toEqual(["Mine", "Other", "Other"]);
});

test("only settings a look can have are read back", () => {
  expect(readTvLook(JSON.stringify({ settings: { uiStyle: "swiss", theme: "pink", soloistApiKey: "x", tv: 1 } }))).toEqual({ settings: { uiStyle: "swiss", theme: "dark" } });
});
