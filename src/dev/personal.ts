/** Takes what's about the person out of a snapshot, so they can send it to someone. Made to hide too much, not too little. */

const HIDDEN = "(hidden)";
/** What songs, lists and people are called under, without "_", "-" and spaces. */
const PERSONAL = /^(title|artist|artists|album|albumartist|albumname|trackname|artistname|name|byname|user|username|path|paths|folder|folders|uri|url|address|code|label|note|notes|search|text|query|link|currentlyric|nextlyric|lyrics|lines|plainlyrics|syncedlyrics|cover|coverurl|albumart|coverdataurl|genre|lost|blocked|server|key|id|ids|queueuid|trackid|datafolder|devtoolsfile|timezone|language|devicename|outputdevice|lat|lon|city|place|releasename|recordingname|\w*(url|uri|link|links|isrcs?))$/;
/** These names say what something in Glint is. */
const KEPT_IN = new Set(["glint", "system", "storage", "permissions", "works", "calls"]);

const isPersonal = (name: string) => PERSONAL.test(name.toLowerCase().replace(/[_\s-]/g, ""));

/** Services that Glint asks for everyone. Any other address is somebody's own. */
const KNOWN_HOSTS = /(^|\.)(localhost|lrclib\.net|listenbrainz\.org|credits\.fm|reccobeats\.com|glintmedia\.app|github\.com|githubusercontent\.com|gitlab\.com|spotify\.com|spotifycdn\.com|scdn\.co|govee\.com|w3\.org)$|^127\.0\.0\.1$/i;

const AUDIO_FILE = /(?:[a-z]:)?[^\s"'<>|:*?]*[\\/][^"'<>|:*?\n]*?\.(?:mp3|flac|wav|m4a|aac|ogg|opus|wma|aiff?|alac|lrc|m3u8?|mp4|webm)\b/gi;

/** In free text, such as the lines of the log. `names` are songs, artists and lists that Glint knows. */
export function cleanPersonal(text: string, names: readonly string[]): string {
  let out = text;
  // The longest first, or a part of a name would stay
  for (const name of names) if (out.includes(name)) out = out.split(name).join(HIDDEN);
  return out
    .replace(/\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g, HIDDEN)
    .replace(/([?&][\w.-]+=)[^&\s"']+/g, `$1${HIDDEN}`)
    .replace(/"([\w -]+)":"(?:[^"\\]|\\.)+"/g, (all, name: string) => (isPersonal(name) ? `"${name}":"${HIDDEN}"` : all))
    // With the code of a Jam anyone can walk in, and the others say what was played
    .replace(/(\/jam\/|\/isrc\/|open\.spotify\.com\/|spotify:\w+:)[\w/-]+/gi, `$1${HIDDEN}`)
    .replace(AUDIO_FILE, "(file)")
    .replace(/\b((?:https?|wss?):\/\/)(\[[^\]\s]*\]|[^\s/:"'<>?#()]+)/gi, (all, start: string, host: string) => (KNOWN_HOSTS.test(host) ? all : `${start}(address)`))
    .replace(/((?:\/Users|\/home|\\Users|\\\\Users)(?:\/|\\{1,2}))[^\\/\s"']+/gi, `$1${HIDDEN}`)
    .replace(/\b(?!127\.0\.0\.1\b)\d{1,3}(?:\.\d{1,3}){3}\b/g, "(address)")
    .replace(/\b[\w-]+\.(?:local|lan|home|internal)\b/gi, "(address)");
}

/** Short names, like "Up", are also everyday words. Those are only hidden where they're surely a name. */
export const namesToHide = (names: Iterable<string | null | undefined>): string[] =>
  [...new Set([...names].filter((n): n is string => typeof n === "string" && n.trim().length > 3))].sort((a, b) => b.length - a.length);

/** A line of the log. Its text is what the snapshot is for, so it's cleaned instead of hidden. */
export const cleanEntry = <T extends { text: string; details?: unknown }>(entry: T, names: readonly string[]): T => ({
  ...entry, text: cleanPersonal(entry.text, names), ...(entry.details !== undefined && { details: withoutPersonal(entry.details, names) }),
});

export function withoutPersonal(value: unknown, names: readonly string[]): unknown {
  const clean = (item: unknown, kept: boolean): unknown => {
    if (typeof item === "string") return cleanPersonal(item, names);
    if (Array.isArray(item)) return item.map((i) => clean(i, kept));
    if (typeof item !== "object" || item === null) return item;
    return Object.fromEntries(
      Object.entries(item).map(([name, inside]) => {
        const personal = isPersonal(name) && (!kept || /folder|file|zone|language/.test(name));
        // Whether there was one, and how many, can matter for the bug
        if (personal && typeof inside === "string" && inside) return [name, HIDDEN];
        if (personal && Array.isArray(inside) && inside.every((i) => typeof i === "string")) return [name, `(${inside.length} hidden)`];
        return [cleanPersonal(name, names), clean(inside, kept || KEPT_IN.has(name))];
      })
    );
  };
  return clean(value, false);
}
