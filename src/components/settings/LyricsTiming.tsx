import { findSong, type SongName } from "@/lib/lyrics/songLyrics";
import { useAppStore } from "@/store/appStore";
import { useSongLyricsStore } from "@/store/songLyricsStore";

const STEP_MS = 100;
const WIDE_STEP_MS = 1000;

/** Moves the lyrics earlier or later when they don't line up with the song. */
function Timing({ label, offset, setOffset, wide, name }: { label: string; name?: string; offset: number; setOffset: (ms: number) => void; wide?: boolean }) {
  const shown = `${offset > 0 ? "+" : offset < 0 ? "−" : ""}${(Math.abs(offset) / 1000).toFixed(1)} s`;
  const button = "h-7 min-w-7 cursor-pointer rounded-full hover:bg-accent hover:text-foreground";
  const step = (ms: number, text: string) => {
    const does = `Show lyrics ${Math.abs(ms) / 1000} s ${ms < 0 ? "later" : "earlier"}`;
    return <button type="button" aria-label={does} title={does} onClick={() => setOffset(offset + ms)} className={button}>{text}</button>;
  };
  return (
    <div role="group" aria-label={label} title={label} className="inline-flex shrink-0 items-center rounded-full border border-border/70 bg-background/40 px-1 text-xs tabular-nums">
      {name && <span aria-hidden className="pl-2 pr-1 text-muted-foreground">{name}</span>}
      {wide && step(-WIDE_STEP_MS, "−1")}
      {step(-STEP_MS, "−")}
      <button type="button" aria-label={`${label} ${shown}. Reset`} title="Reset" onClick={() => setOffset(0)} className={`${button} min-w-14 ${offset === 0 ? "text-muted-foreground" : "font-semibold text-primary"}`}>{shown}</button>
      {step(STEP_MS, "+")}
      {wide && step(WIDE_STEP_MS, "+1")}
    </div>
  );
}

/** For every song, such as when headphones add a delay. */
export function LyricsTiming() {
  const offset = useAppStore((s) => s.lyricsOffsetMs);
  const setOffset = useAppStore((s) => s.setLyricsOffsetMs);
  return <Timing label="Lyrics timing for all songs" offset={offset} setOffset={setOffset} />;
}

/** For one song. It's remembered. */
export function SongTiming({ song, wide }: { song: SongName; wide?: boolean }) {
  const offset = useSongLyricsStore((s) => findSong(s.songs, song)?.offsetMs ?? 0);
  const setOffset = useSongLyricsStore((s) => s.setOffset);
  return (
    <Timing
      label="Lyrics timing for this song"
      name="Timing"
      offset={offset}
      setOffset={(ms) => {
        try {
          setOffset(song, ms);
        } catch (err) {
          console.warn("Lyrics timing:", err);
        }
      }}
      wide={wide}
    />
  );
}
