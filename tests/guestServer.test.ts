/** A guest account on a music server, in the link to a Jam. */
import { expect, test } from "bun:test";
import { readAppLink } from "../src/lib/appLink";
import { hideInText } from "../src/lib/dev/redact";
import { accountInLink, hostOf, jamLinkWith, MAX_ACCOUNT_LINK, onlyAtHome, packAccount } from "../src/lib/jam/guestServer";
import { readCode } from "../src/lib/jam/protocol";

const guest = { address: "https://music.example.com:4533/sub", username: "Gäste", secret: "pass wörd #/+?=🎵" };
const coded = (value: unknown) => `https://glintmedia.app/jam/ABCD-2345#s=${btoa(JSON.stringify(value)).replace(/=+$/, "")}`;

test("comes back out of the link, which still works as a plain one", () => {
  const link = jamLinkWith("ABCD2345", guest);
  expect(link).toStartWith("https://glintmedia.app/jam/ABCD-2345#s=");
  expect(link).toMatch(/#s=[\w-]+$/);
  expect(accountInLink(link)).toEqual(guest);
  expect(accountInLink(` ${link}\n`)).toEqual(guest);
  expect(readCode(link)).toBe("ABCD2345");
  expect(readAppLink(link.replace("https://glintmedia.app/jam/", "glint://jam/"))).toEqual({ to: "jam", code: "ABCD2345", account: guest });
  expect(jamLinkWith("ABCD2345", null)).toBe("https://glintmedia.app/jam/ABCD-2345");
});

test("the dev tools don't show it", () => {
  const data = packAccount(guest)!;
  for (const link of [jamLinkWith("ABCD2345", guest), `glint://jam/ABCD-2345#s=${data}`]) expect(hideInText(link)).not.toContain(data);
});

test("ignores damaged and harmful ones", () => {
  const longest = { address: `https://${"a".repeat(292)}`, username: "é".repeat(100), secret: "漢".repeat(200) };
  expect(jamLinkWith("ABCD2345", longest).length).toBeLessThan(MAX_ACCOUNT_LINK);
  expect(packAccount({ ...guest, secret: "x".repeat(201) })).toBeNull();
  expect(packAccount({ ...guest, username: " " })).toBeNull();
  expect(accountInLink(coded(["https://a.example", "u", "p"]))).not.toBeNull();
  for (const bad of [null, {}, [], ["https://a.example", "u"], ["https://a.example", "u", "p", 1], ["https://a.example", "u", 5], ["https://a.example", "u\n", "p"], ["javascript:alert(1)", "u", "p"], ["file:///c:/x", "u", "p"], ["https://me:pw@a.example", "u", "p"], ["", "u", "p"]]) {
    expect(accountInLink(coded(bad))).toBeNull();
  }
  for (const link of ["", "ABCD-2345", "https://glintmedia.app/jam/ABCD-2345#s=", "https://glintmedia.app/jam/ABCD-2345#s=%%%", "https://glintmedia.app/jam/ABCD-2345#s=abc", `x#s=${"a".repeat(MAX_ACCOUNT_LINK)}`]) expect(accountInLink(link)).toBeNull();
});

test("says whose server it is, and who can reach it", () => {
  expect(hostOf("https://music.example.com:4533/sub")).toBe("music.example.com:4533");
  // What looks like a name before the @ isn't the server
  expect(accountInLink(coded(["https://good.example@bad.example", "u", "p"]))).toBeNull();
  for (const home of ["http://192.168.1.10:4533", "http://nas.local", "http://nas", "http://10.0.0.2", "http://172.20.1.1", "http://localhost:4533", "http://[fd00::1]:4533"]) expect(onlyAtHome(home)).toBe(true);
  for (const far of ["https://music.example.com", "https://172.50.1.1", "https://8.8.8.8", "https://[2001:db8::1]"]) expect(onlyAtHome(far)).toBe(false);
});
