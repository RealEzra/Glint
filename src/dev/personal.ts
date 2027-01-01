/** Takes what's about the person out of a snapshot, so they can send it to someone. Made to hide too much, not too little. */

const HIDDEN = "(hidden)";
/** What songs, lists and people are called under. */
const PERSONAL = /^(title|artist|artists|album|albumartist|albumname|trackname|artistname|name|byname|user|username|path|paths|folder|folders|uri|url|address|code|label|note|notes|search|text|query|link|currentlyric|nextlyric|lyrics|lines|plainlyrics|syncedlyrics|cover|coverurl|albumart|coverdataurl|genre|lost|blocked|server|key|id|ids|queueuid|trackid|data folder|dev tools file|time zone|language|devicename|outputdevice|lat|lon|city|place)$/;
/** These names say what something in Glint is. */
const KEPT_IN = new Set(["glint", "system", "storage", "permissions", "works", "calls"]);

const AUDIO_FILE = /(?:[a-z]:)?[^\s"'<>|:*?]*[\\/][^"'<>|:*?\n]*?\.(?:mp3|flac|wav|m4a|aac|ogg|opus|wma|aiff?|alac|lrc|m3u8?|mp4|webm)\b/gi;

/** In free text, such as the lines of the log. `names` are songs, artists and lists that Glint knows. */
export function cleanPersonal(text: string, names: readonly string[]): string {
  let out = text;
  // The longest first, or a part of a name would stay
  for (const name of names) if (out.includes(name)) out = out.split(name).join(HIDDEN);
  return out
    .replace(/\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g, HIDDEN)
    .replace(/([?&][\w.-]+=)[^&\s"']+/g, `$1${HIDDEN}`)
    .replace(AUDIO_FILE, "(file)")
    .replace(/((?:\/Users|\/home|\\Users|\\\\Users)(?:\/|\\{1,2}))[^\\/\s"']+/gi, `$1${HIDDEN}`)
    .replace(/\b(?!127\.0\.0\.1\b)\d{1,3}(?:\.\d{1,3}){3}\b/g, "(address)")
    .replace(/\b[\w-]+\.(?:local|lan|home|internal)\b/gi, "(address)");
}

/** Short names, like "Up", are also everyday words. Those are only hidden where they're surely a name. */
export const namesToHide = (names: Iterable<string | null | undefined>): string[] =>
  [...new Set([...names].filter((n): n is string => typeof n === "string" && n.trim().length > 3))].sort((a, b) => b.length - a.length);

export function withoutPersonal(value: unknown, names: readonly string[]): unknown {
  const clean = (item: unknown, kept: boolean): unknown => {
    if (typeof item === "string") return cleanPersonal(item, names);
    if (Array.isArray(item)) return item.map((i) => clean(i, kept));
    if (typeof item !== "object" || item === null) return item;
    return Object.fromEntries(
      Object.entries(item).map(([name, inside]) => {
        const personal = PERSONAL.test(name.toLowerCase()) && (!kept || /folder|file|zone|language/.test(name));
        // Whether there was one, and how many, can matter for the bug
        if (personal && typeof inside === "string" && inside) return [name, HIDDEN];
        if (personal && Array.isArray(inside) && inside.every((i) => typeof i === "string")) return [name, `(${inside.length} hidden)`];
        return [cleanPersonal(name, names), clean(inside, kept || KEPT_IN.has(name))];
      })
    );
  };
  return clean(value, false);
}
