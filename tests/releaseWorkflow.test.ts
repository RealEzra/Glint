/** What a release must not get wrong, because nobody would notice until people can't update. */
import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFingerprint, signerProblem, signersIn } from "../scripts/check-apk-signer";

const KEY = "0123456789abcdef".repeat(4);
const OTHER = "fedcba9876543210".repeat(4);
const printed = (digest: string) => `Signer #1 certificate DN: CN=Test
Signer #1 certificate SHA-256 digest: ${digest}
Signer #1 certificate SHA-1 digest: ${"ab".repeat(20)}
Signer #1 certificate MD5 digest: ${"cd".repeat(16)}
`;

test("only Glint's own key passes", () => {
  expect(signersIn(printed(KEY))).toEqual([KEY]);
  expect(signerProblem(printed(KEY), KEY)).toBeNull();
  expect(signerProblem(printed(KEY.toUpperCase()), KEY)).toBeNull();
  expect(signerProblem(printed(OTHER), KEY)).toContain("another key");
  expect(signerProblem(printed(KEY) + printed(OTHER), KEY)).toContain("another key");
  expect(signerProblem("DOES NOT VERIFY", KEY)).toContain("isn't signed");
});

test("a fingerprint may have colons and capitals, as keytool writes it", () => {
  expect(readFingerprint(` ${KEY.toUpperCase().match(/../g)!.join(":")}\n`)).toBe(KEY);
  for (const wrong of ["", "abc", KEY + "00", "g".repeat(64)]) expect(readFingerprint(wrong)).toBeNull();
});

const run = (args: string[], env: Record<string, string>) => {
  const { exitCode, stdout } = Bun.spawnSync([process.execPath, join(import.meta.dir, "../scripts/check-apk-signer.ts"), ...args], {
    // Bun reads .env files from the folder it starts in, and one there may have a real key
    cwd: tmpdir(),
    env: { PATH: process.env.PATH ?? "", SystemRoot: process.env.SystemRoot ?? "", ...env },
  });
  return [exitCode, stdout.toString()] as const;
};

test("the release stops before the build when the key or its fingerprint is missing", () => {
  expect(run([], { ANDROID_CERT_SHA256: KEY })).toEqual([1, expect.stringContaining("ANDROID_KEYSTORE_BASE64")]);
  expect(run([], { ANDROID_KEYSTORE_BASE64: "made up" })).toEqual([1, expect.stringContaining("ANDROID_CERT_SHA256")]);
  expect(run([], { ANDROID_KEYSTORE_BASE64: "made up", ANDROID_CERT_SHA256: KEY })[0]).toBe(0);
  // And when nobody can say who signed it
  expect(run(["nothing.apk"], { ANDROID_CERT_SHA256: KEY, ANDROID_HOME: import.meta.dir })[0]).toBe(1);
});

test("the workflow checks the key before the build, and the app before it's uploaded", () => {
  const release = readFileSync(join(import.meta.dir, "../.github/workflows/release.yml"), "utf8");
  const places = ["run scripts/check-apk-signer.ts\n", "android build --apk", "run scripts/check-apk-signer.ts glint-android.apk", "upload \"$RELEASE_TAG\" glint-android.apk"]
    .map((text) => release.replaceAll("\r\n", "\n").indexOf(text));
  expect(places.every((place) => place > 0)).toBe(true);
  expect(places).toEqual([...places].sort((a, b) => a - b));
});

const folder = join(import.meta.dir, "../.github/workflows");
const workflows = readdirSync(folder).map((name) => [name, readFileSync(join(folder, name), "utf8").replaceAll("\r\n", "\n")] as const);

test("other people's actions are named by commit, since a tag can be moved", () => {
  for (const [name, text] of workflows) {
    for (const [, action] of text.matchAll(/^ *(?:- )?uses: (.+)$/gm)) {
      if (!action.startsWith("./")) expect(`${name}: ${action}`).toMatch(/@[0-9a-f]{40} # \S+/);
    }
    expect(text).not.toContain("bun-version: latest");
    for (const [line] of text.matchAll(/bun install.*/g)) expect(`${name}: ${line}`).toContain("--frozen-lockfile");
  }
});

test("a release waits for the tests of the tag that it builds", () => {
  const release = Object.fromEntries(workflows)["release.yml"];
  const { jobs } = Bun.YAML.parse(release) as { jobs: Record<string, { needs?: string[]; uses?: string; with?: { ref: string } }> };
  expect(jobs.tests).toMatchObject({ uses: "./.github/workflows/tests.yml", with: { ref: "${{ inputs.tag || github.ref_name }}" } });
  const waits = (job: string): boolean => job === "tests" || Boolean(jobs[job].needs?.some(waits));
  expect(Object.keys(jobs).filter((job) => !waits(job))).toEqual([]);
});
