import { expect, test } from "bun:test";
import { pickLanAddress } from "../src/lib/lanAddress";

test("uses the best address until someone chooses another, and forgets a choice that's gone", () => {
  const all = [{ name: "Wi-Fi", ip: "192.168.1.20" }, { name: "Ethernet", ip: "10.0.0.5" }];
  expect(pickLanAddress(all, null)?.ip).toBe("192.168.1.20");
  expect(pickLanAddress(all, "Ethernet")?.ip).toBe("10.0.0.5");
  expect(pickLanAddress(all, "NordLynx")?.ip).toBe("192.168.1.20");
  expect(pickLanAddress([], "Ethernet")).toBeNull();
});
