/**
 * A guest account on someone's music server, in the link to their Jam. It's after the #, which browsers never send to a
 * website, so only the people with the link have it.
 */
import { jamLink } from "./protocol";

export interface GuestAccount {
  address: string;
  username: string;
  secret: string;
}

const MAX_ADDRESS = 300;
const MAX_NAME = 100;
const MAX_SECRET = 200;
/** Enough for the longest account, with letters that take up several bytes. */
export const MAX_ACCOUNT_LINK = 4000;

const fits = (value: unknown, max: number): value is string => typeof value === "string" && value.trim() !== "" && value.length <= max && !/\p{Cc}/u.test(value);

/** Such as "https://music.example.com". Null for anything that isn't a plain web address. */
function readAddress(typed: string): string | null {
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(typed.trim()) ? typed.trim() : `https://${typed.trim()}`);
    return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.origin + url.pathname.replace(/\/+$/, "") : null;
  } catch {
    return null;
  }
}

/** Null when it can't be in a link, such as with a very long password. */
export function packAccount({ address, username, secret }: GuestAccount): string | null {
  if (!fits(address, MAX_ADDRESS) || !fits(username, MAX_NAME) || !fits(secret, MAX_SECRET)) return null;
  const bytes = new TextEncoder().encode(JSON.stringify([address.trim(), username.trim(), secret]));
  return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join("")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** The account in a link to a Jam, or null when there's none or it's damaged. The Jam works without it. */
export function accountInLink(link: string): GuestAccount | null {
  const data = link.length <= MAX_ACCOUNT_LINK ? /#s=([\w-]+)$/.exec(link.trim())?.[1] : null;
  if (!data) return null;
  try {
    const bytes = Uint8Array.from(atob(data.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    const read: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!Array.isArray(read) || read.length !== 3) return null;
    const [typed, username, secret] = read as unknown[];
    if (!fits(typed, MAX_ADDRESS) || !fits(username, MAX_NAME) || !fits(secret, MAX_SECRET)) return null;
    const address = readAddress(typed);
    return address ? { address, username, secret } : null;
  } catch {
    return null;
  }
}

/** The link to a Jam, with the account when the host shares one. */
export function jamLinkWith(code: string, account: GuestAccount | null): string {
  const data = account && packAccount(account);
  return data ? `${jamLink(code)}#s=${data}` : jamLink(code);
}

/** The part of an address that says whose server it is, such as "music.example.com:4533". */
export function hostOf(address: string): string {
  const clean = readAddress(address);
  return clean ? new URL(clean).host : address;
}

/** Whether only people in the same home reach this address. */
export function onlyAtHome(address: string): boolean {
  const clean = readAddress(address);
  if (!clean) return false;
  const host = new URL(clean).hostname.replace(/^\[|\]$/g, "");
  return /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) || /\.(local|lan|home|internal|localhost)$|\.home\.arpa$/.test(host)
    || (host.includes(":") ? /^(::1$|f[cd]|fe[89ab])/.test(host) : !host.includes("."));
}
