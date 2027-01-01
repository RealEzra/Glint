import { expect, test } from "bun:test";

const html = await Bun.file(new URL("../src-tauri/src/pair.html", import.meta.url)).text();
const script = html.match(/<script>([\s\S]*)<\/script>/)![1];

/** Opens the page with a code in its link, and gives what it says after the server's answer. */
async function answerTo(pathname: string, status: number) {
  const parts: Record<string, Record<string, unknown>> = {};
  const element = (id = ""): Record<string, unknown> => ({
    id, textContent: "", className: "", value: "", focus() {}, replaceChildren: (...c: { textContent: string }[]) => (parts[id].textContent = c.map((x) => x.textContent).join()),
  });
  const get = (id: string) => (parts[id] ??= element(id));
  new Function("location", "document", "history", "navigator", "fetch", "window", script)(
    { hash: "#pair=abc", pathname, search: "" },
    { getElementById: get, querySelector: get, createElement: () => element(), body: element() },
    { replaceState() {} }, { maxTouchPoints: 0 },
    async () => ({ ok: false, status }), { addEventListener() {} }
  );
  for (let i = 0; i < 5; i++) await Promise.resolve();
  return { status: String(parts.status.textContent), steps: String(parts.steps?.textContent ?? "") };
}

test("an overlay in OBS is told to get a new link, since it can't scan a code", async () => {
  for (const status of [403, 429]) {
    const obs = await answerTo("/obs", status);
    expect(obs.status).toContain("Copy a new link in Glint > Settings > Stream overlay");
    expect(obs.status + obs.steps).not.toMatch(/scan/i);
    expect(obs.steps).toContain("Stream overlay");
    const phone = await answerTo("/", status);
    expect(phone.status).toContain("Scan");
    expect(phone.steps).toBe("");
  }
});
