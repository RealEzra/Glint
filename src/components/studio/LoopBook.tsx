import { useEffect, useState } from "react";
import { AudioLines, FileMusic, FolderOpen, Pencil, Save, Trash2 } from "lucide-react";
import type { PlayAlong } from "@/lib/local/playAlong";
import { type LoopSet, MAX_SET_NAME, MOST_SETS, nextName, setName, toSet } from "@/lib/studio/loopBook";
import { exportLoops } from "@/lib/studio/loopExport";
import { useLoopBook } from "@/lib/studio/loopBookStore";
import { useStudioStore } from "@/lib/studio/studioStore";
import { MAX_TEMPO, MIN_TEMPO } from "@/lib/studio/tools";
import { safeName } from "@/lib/lyrics/lyricsFile";
import { saveFile } from "@/lib/saveFile";
import { useMessageStore } from "@/store/messageStore";

const say = (text: string, undo?: () => void) => useMessageStore.getState().show(text, undo && { undo });
const NO_ROOM = "There's no room left to save this. Delete some saved loops first.";

/** Plays kept loops. They bring their tempo, unless what's played here follows a song. */
function open(set: LoopSet, along: PlayAlong, follows: boolean) {
  const { keysTempo, keysOwn, keysDrums, change } = useStudioStore.getState();
  const { tidy } = along.loops;
  const tempo = Math.min(MAX_TEMPO, Math.max(MIN_TEMPO, set.bpm));
  // Before the loops, so their first notes are at their own speed
  if (!follows) along.ownBpm = tempo;
  along.loops.tidy = set.tidy;
  const back = along.loadLoops(set.loops);
  change({ keysDrums: set.drums, ...(set.own && { keysOwn: set.own }), ...(!follows && { keysTempo: tempo }) });
  say(`Playing “${set.name}”`, () => {
    along.loops.tidy = tidy;
    change({ keysDrums, keysOwn, keysTempo });
    back();
  });
}

/** Keeps the loops that play now, and brings back older ones. `canSave` is false while all of them are empty. */
export function LoopBook({ along, canSave, follows }: { along: PlayAlong; canSave: boolean; follows: boolean }) {
  const { sets, save, look } = useLoopBook();
  const [name, setTyped] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [split, setSplit] = useState(false);
  const [making, setMaking] = useState(false);
  useEffect(look, [look]);

  const now = (title: string) => {
    const { keysDrums, keysOwn } = useStudioStore.getState();
    return toSet(title, along.loops.loops, { bpm: along.beatsPerMinute, tidy: along.loops.tidy, drums: keysDrums, own: keysOwn, now: Date.now(), id: crypto.randomUUID() });
  };
  const exportAs = async (kind: "wav" | "mid") => {
    const set = now(setName(name ?? "") || nextName(sets));
    if (!set) return;
    setMaking(true);
    try {
      const { files, cut } = await exportLoops(set, kind, split, along.sound?.context);
      const title = `${safeName(set.name) || "Loops"} ${Math.round(set.bpm * 10) / 10} BPM`;
      let saved = 0;
      for (const { which, ending, data } of files) {
        // Someone who closes one window doesn't want the next one
        if (!(await saveFile(`${title}${which}.${ending}`, data))) break;
        saved++;
      }
      if (saved === 0) return;
      const what = saved > 1 ? `Saved ${saved} files` : "Saved the file";
      say(cut ? `${what}. It ends after 64 bars, since loops of these lengths take longer to line up.` : kind === "mid" ? `${what} with the notes and drums. Your music program chooses the sounds.` : `${what}. ${saved > 1 ? "They repeat" : "It repeats"} without a gap.`);
    } catch (e) {
      useMessageStore.getState().showError(e instanceof Error ? e.message : String(e));
    } finally {
      setMaking(false);
    }
  };

  const keep = () => {
    const title = setName(name ?? "") || nextName(sets);
    if (sets.length >= MOST_SETS) return useMessageStore.getState().showError(`You can keep up to ${MOST_SETS} sets of loops. Delete one first.`);
    const set = now(title);
    if (!set) return;
    if (!save([set, ...sets])) return useMessageStore.getState().showError(NO_ROOM);
    setTyped(null);
    say(`Saved “${set.name}”`);
  };
  const remove = (set: LoopSet) => {
    const before = sets;
    save(sets.filter((s) => s.id !== set.id));
    say(`Deleted “${set.name}”`, () => void save(before));
  };
  const rename = () => {
    const title = setName(renaming?.name);
    if (title) save(sets.map((s) => (s.id === renaming?.id ? { ...s, name: title } : s)));
    setRenaming(null);
  };

  return (
    <section aria-label="Saved loops" className="studio-book">
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          keep();
        }}
      >
        <input className="studio-own-name" aria-label="Name for these loops" placeholder={nextName(sets)} maxLength={MAX_SET_NAME} value={name ?? ""} disabled={!canSave} onChange={(e) => setTyped(e.target.value)} />
        <button type="submit" className="studio-key" disabled={!canSave} title="Keeps the loops, the drum machine and the tempo"><Save aria-hidden /> Save these loops</button>
      </form>
      <div role="group" aria-label="Export these loops" aria-busy={making} className="flex flex-wrap items-center gap-2">
        <span aria-hidden className="studio-engraved">Export</span>
        <button type="button" className="studio-key" disabled={!canSave || making} title="A sound file that repeats without a gap. Muted loops are left out." onClick={() => void exportAs("wav")}><AudioLines aria-hidden /> {making ? "Making the file…" : "Sound (WAV)"}</button>
        <button type="button" className="studio-key" disabled={!canSave || making} title="The notes and drums, to change them in a music program" onClick={() => void exportAs("mid")}><FileMusic aria-hidden /> Notes (MIDI)</button>
        <button type="button" className="studio-key" aria-pressed={split} disabled={making} title="A file for each loop instead of one with all of them" onClick={() => setSplit(!split)}>One file per loop</button>
      </div>
      {sets.length === 0 ? (
        <p className="text-xs text-muted-foreground">{canSave ? "Nothing saved yet. Loops are gone when you close Glint, unless you save them here." : "Nothing saved yet. Record a loop first, and then you can keep it here."}</p>
      ) : (
        <ul className="studio-book-list">
          {sets.map((set) => {
            const count = set.loops.filter(Boolean).length;
            return (
              <li key={set.id}>
                {renaming?.id === set.id ? (
                  <form
                    className="flex min-w-0 flex-1 items-center gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      rename();
                    }}
                  >
                    <input autoFocus className="studio-own-name" aria-label={`New name for ${set.name}`} maxLength={MAX_SET_NAME} value={renaming.name} onChange={(e) => setRenaming({ id: set.id, name: e.target.value })} onKeyDown={(e) => {
                      if (e.key !== "Escape") return;
                      e.stopPropagation();
                      setRenaming(null);
                    }} />
                    <button type="submit" className="studio-key" disabled={!setName(renaming.name)}>Save</button>
                  </form>
                ) : (
                  <>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{set.name}</p>
                      <p className="truncate text-xs text-muted-foreground">{count} {count === 1 ? "loop" : "loops"} · {Math.round(set.bpm)} BPM · {new Date(set.savedAt).toLocaleDateString(undefined, { dateStyle: "medium" })}</p>
                    </div>
                    <button type="button" className="studio-key" aria-label={`Open ${set.name}`} onClick={() => open(set, along, follows)}><FolderOpen aria-hidden /> Open</button>
                    <button type="button" className="studio-key studio-octave" aria-label={`Rename ${set.name}`} title="Rename" onClick={() => setRenaming({ id: set.id, name: set.name })}><Pencil aria-hidden /></button>
                    <button type="button" className="studio-key studio-octave" aria-label={`Delete ${set.name}`} title="Delete" onClick={() => remove(set)}><Trash2 aria-hidden /></button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
