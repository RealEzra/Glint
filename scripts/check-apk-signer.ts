/**
 * Stops a release whose Android app isn't signed with Glint's own key. Nobody could update to it, or from it, without losing everything.
 * The release workflow runs it: `check-apk-signer.ts` before the build, and `check-apk-signer.ts glint-android.apk` after it.
 * The certificate's fingerprint is public. It comes from the repository variable ANDROID_CERT_SHA256.
 */
import { spawnSync } from "node:child_process";
import { join } from "node:path";

/** 64 small letters and numbers, from a fingerprint with or without colons. Null when it isn't one. */
export function readFingerprint(text: string): string | null {
  const plain = text.replace(/[\s:]/g, "").toLowerCase();
  return /^[0-9a-f]{64}$/.test(plain) ? plain : null;
}

/** The fingerprints in what `apksigner verify --print-certs` prints. */
export const signersIn = (printed: string): string[] => [
  ...new Set([...printed.matchAll(/certificate SHA-256 digest:\s*([0-9a-f]{64})\b/gi)].map((m) => m[1].toLowerCase())),
];

/** What's wrong, or null when the app is signed with this key and no other. */
export function signerProblem(printed: string, expected: string): string | null {
  const signers = signersIn(printed);
  if (signers.length === 0) return "The app isn't signed, or apksigner didn't say by whom.";
  if (signers.length === 1 && signers[0] === expected) return null;
  return `The app is signed with another key than the one people have (${signers.join(", ")}). If you changed the key on purpose, change the variable ANDROID_CERT_SHA256 too.`;
}

if (import.meta.main) {
  const fail = (why: string) => {
    console.log(`::error title=Android key::${why}`);
    process.exit(1);
  };
  const [apk] = process.argv.slice(2);
  const expected = readFingerprint(process.env.ANDROID_CERT_SHA256 ?? "");
  if (!process.env.ANDROID_KEYSTORE_BASE64 && !apk) fail("The secret ANDROID_KEYSTORE_BASE64 is missing or empty, so the app would be signed with a throwaway key.");
  if (!expected) fail("The repository variable ANDROID_CERT_SHA256 is missing or isn't a SHA-256 fingerprint. `apksigner verify --print-certs` shows it for the app of an earlier release.");
  if (apk) {
    const tool = join(process.env.ANDROID_HOME ?? "", "build-tools", process.env.BUILD_TOOLS ?? "35.0.0", "apksigner");
    const { status, stdout, stderr } = spawnSync(tool, ["verify", "--print-certs", apk], { encoding: "utf8" });
    if (status !== 0) fail(`apksigner doesn't accept the app. ${(stderr ?? "").trim().split("\n")[0]}`);
    const problem = signerProblem(stdout, expected!);
    if (problem) fail(problem);
    console.log("The app is signed with Glint's own key.");
  }
}
