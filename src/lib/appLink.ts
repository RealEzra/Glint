/**
 * Links that open Glint, such as glint://jam/ABCD-2345 or glint://tape#…. Any website can use one, so they only ever
 * bring up a question, and everything else in them is ignored.
 */
import { accountInLink, type GuestAccount } from "@/lib/jam/guestServer";
import { readCode, showCode } from "@/lib/jam/protocol";
import { dataInTapeLink } from "@/lib/tape/tapeLink";

export type AppLink = { to: "jam"; code: string; account: GuestAccount | null } | { to: "tape"; data: string };

export function readAppLink(link: unknown): AppLink | null {
  if (typeof link !== "string") return null;
  const jam = /^glint:\/\/jam\/([^/?#\s]{8,12})\/?(?:[?#].*)?$/i.exec(link);
  if (jam) {
    const code = readCode(jam[1]);
    return code ? { to: "jam", code, account: accountInLink(link) } : null;
  }
  const data = /^glint:\/\/tape\/?#/i.test(link) ? dataInTapeLink(link) : null;
  return data ? { to: "tape", data } : null;
}

export const jamAppLink = (code: string) => `glint://jam/${showCode(code)}`;
export const tapeAppLink = (data: string) => `glint://tape#${data}`;
