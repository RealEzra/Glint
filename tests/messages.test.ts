import { beforeEach, expect, test } from "bun:test";
import { nameSongs, QUEUE_MESSAGE, useMessageStore } from "../src/store/messageStore";

const store = useMessageStore.getState;
beforeEach(() => store().dismiss());

test("shows only the newest message", () => {
  store().show("One");
  const first = store().message!.id;
  store().show("Two", { undo: () => {} });
  expect(store().message).toMatchObject({ text: "Two", error: false });
  expect(store().message!.id).not.toBe(first);
});

test("the same error again keeps its place, but can come back after it was dismissed", () => {
  store().showError("Broken");
  const { id } = store().message!;
  store().showError("Broken");
  expect(store().message!.id).toBe(id);
  store().dismiss();
  store().showError("Broken");
  expect(store().message!.id).not.toBe(id);
});

test("a newer queue change only takes away messages about the queue", () => {
  store().show("Removed", { about: QUEUE_MESSAGE });
  store().dismiss(QUEUE_MESSAGE);
  expect(store().message).toBeNull();
  store().show("Saved");
  store().dismiss(QUEUE_MESSAGE);
  expect(store().message?.text).toBe("Saved");
});

test("names one song and counts several", () => {
  expect(nameSongs([{ title: "A" }])).toBe("“A”");
  expect(nameSongs([{ title: "A" }, { title: "B" }])).toBe("2 songs");
});
