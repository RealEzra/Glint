import { expect, test } from "bun:test";
import config from "../src-tauri/tauri.conf.json";

const { csp, dangerousDisableAssetCspModification } = config.app.security;

test("only Glint's own scripts run in the app", () => {
  // Tauri adds the two small scripts of index.html by their hash
  expect(csp["default-src"]).toBe("'self'");
  expect(csp["script-src"]).toBe("'self'");
  expect(csp["object-src"]).toBe("'none'");
});

test("styles that components add stay allowed", () => {
  expect(csp["style-src"]).toContain("'unsafe-inline'");
  // With a nonce from Tauri, browsers would ignore unsafe-inline
  expect(dangerousDisableAssetCspModification).toEqual(["style-src"]);
});

test("songs, covers and calls to the app have an address on every system", () => {
  // Windows and Android use http://<name>.localhost, the others <name>:
  const uses: [keyof typeof csp, string][] = [["img-src", "asset"], ["media-src", "asset"], ["media-src", "glint-music"], ["connect-src", "asset"], ["connect-src", "glint-music"], ["connect-src", "ipc"]];
  for (const [kind, name] of uses) expect(csp[kind].split(" ")).toEqual(expect.arrayContaining([`${name}:`, `http://${name}.localhost`]));
});
