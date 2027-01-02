/** Makes anything short and safe enough to show in the dev tools. Passwords and keys are hidden, whatever they're in. */

const HIDDEN = "•••";
const MOST_CHARS = 600;
const MOST_ITEMS = 40;
const DEEPEST = 6;

/** What secrets are called, as a whole word or a part of one: `userToken`, `stream_key`, `apiKey`. */
const SECRET_WORDS = new Set(["password", "passwd", "pass", "token", "secret", "authorization", "auth", "cookie", "credential", "credentials", "salt", "pin", "username"]);
/** "key" alone is mostly the name of something, so only these are secret. */
const SECRET_KEYS = new Set(["api", "stream", "private", "access", "secret", "app", "application", "client", "guest", "pairing"]);
/** These answer with their key under a plain name. */
const SECRET_COMMANDS = /^(get_stream_tools|set_stream_tools|reset_stream_key|create_pairing_link|get_pairing|get_jukebox|set_jukebox)$/;

const words = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

export function isSecretName(name: string): boolean {
  const parts = words(name);
  if (parts.some((w) => SECRET_WORDS.has(w) || SECRET_WORDS.has(w.replace(/s$/, "")))) return true;
  return parts.some((w, i) => w === "key" && SECRET_KEYS.has(parts[i - 1])) || /^(api|stream|client|application|access|private)key$|pairingcode$/.test(parts.join(""));
}

/** Secrets inside text: in addresses, headers and pairing links. */
export function hideInText(text: string): string {
  return text
    .replace(/\b(Bearer|Basic|Token)\s+[\w.~+/=-]{6,}/gi, `$1 ${HIDDEN}`)
    .replace(/(:\/\/)[^\s/@]+@/g, `$1${HIDDEN}@`)
    .replace(/(#(?:pair|guest|key)=)[^\s"'&]+/gi, `$1${HIDDEN}`)
    .replace(/\bspak_\w+/gi, HIDDEN)
    .replace(/(--api-key[\s=]+"?)[^\s"]+/gi, `$1${HIDDEN}`)
    .replace(/([?&#](?:u|p|t|s|k|key|code|[\w-]*(?:token|password|passwd|secret|auth|api[_-]?key))=)[^\s"'&#]+/gi, `$1${HIDDEN}`)
    .replace(/("?\b[\w-]*(?:password|passwd|token|secret|(?:api|stream|client|application|access)[_-]?key|pairing[_-]?code|authorization)\b"?\s*[:=]\s*"?)(?!•)[^\s",}]+/gi, `$1${HIDDEN}`)
    // Lights have theirs in the middle of an address, such as "/api/<user>/lights"
    .replace(/(\/api\/(?:v\d+\/)?)(?=[\w-]*[\dA-Z])[\w-]{16,}/g, `$1${HIDDEN}`);
}

const shorten = (text: string) => (text.length > MOST_CHARS ? `${text.slice(0, MOST_CHARS)}… (${text.length - MOST_CHARS} more characters)` : text);

/** Cut before it's searched, since a cover can have a million characters. What's cut off isn't shown anyway. */
function cleanText(text: string): string {
  const start = text.slice(0, 64);
  if (/^(data|blob):/.test(start)) return `${start.split(/[,;]/)[0]}… (${text.length} characters)`;
  const more = text.length - MOST_CHARS * 2;
  const clean = hideInText(more > 0 ? text.slice(0, MOST_CHARS * 2) : text);
  return more > 0 ? `${clean.slice(0, MOST_CHARS)}… (${text.length - MOST_CHARS} more characters)` : shorten(clean);
}

/** A copy that can be kept and saved as JSON. Later changes to the original don't change it. */
export function redact(value: unknown, depth = 0, above: readonly unknown[] = []): unknown {
  if (typeof value === "string") return cleanText(value);
  if (typeof value === "function") return "(function)";
  if (typeof value === "bigint" || typeof value === "symbol") return String(value);
  if (value === undefined) return null;
  if (typeof value !== "object" || value === null) return value;
  if (above.includes(value)) return "(itself)";
  if (depth >= DEEPEST) return Array.isArray(value) ? `(${value.length} items)` : "(more)";
  const inside = [...above, value];
  if (value instanceof Error) return { error: `${value.name}: ${hideInText(value.message)}`, stack: value.stack ? hideInText(value.stack).split("\n").slice(0, 12).join("\n") : undefined };
  if (ArrayBuffer.isView(value)) return `(${value.byteLength} bytes)`;
  if (value instanceof ArrayBuffer) return `(${value.byteLength} bytes)`;
  if (typeof Node !== "undefined" && value instanceof Node) return `<${value.nodeName.toLowerCase()}>`;
  if (value instanceof URL) return cleanText(value.href);
  if (value instanceof URLSearchParams) return cleanText(`?${value}`);
  if (typeof Headers !== "undefined" && value instanceof Headers) return redact(Object.fromEntries(value.entries()), depth, inside);
  if (value instanceof Map || value instanceof Set) return redact([...value], depth, inside);
  if (Array.isArray(value)) {
    const shown = value.slice(0, MOST_ITEMS).map((item) => redact(item, depth + 1, inside));
    return value.length > MOST_ITEMS ? [...shown, `… (${value.length - MOST_ITEMS} more)`] : shown;
  }
  const out: Record<string, unknown> = {};
  for (const [name, item] of Object.entries(value).slice(0, 200)) {
    const empty = item === null || item === undefined || item === "" || typeof item === "boolean";
    out[name] = isSecretName(name) && !empty ? HIDDEN : redact(item, depth + 1, inside);
  }
  return out;
}

/** What a command answered. Some of them are a secret, or have one under a plain name. */
export function redactAnswer(command: string, answer: unknown): unknown {
  if (!SECRET_COMMANDS.test(command)) return redact(answer);
  if (typeof answer !== "object" || answer === null) return answer === null || answer === undefined ? null : HIDDEN;
  const out = redact(answer) as Record<string, unknown>;
  for (const name of Object.keys(out)) if (/key|link|code|url|address/i.test(name) && out[name]) out[name] = HIDDEN;
  return out;
}
