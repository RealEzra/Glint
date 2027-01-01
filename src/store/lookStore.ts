import { create } from "zustand";
import { type Look, lookPrefs, MAX_LOOKS, prefsBefore, type SavedLook } from "@/lib/looks";
import { applyScene } from "@/lib/applyScene";
import { type AppPrefs, useAppStore } from "@/store/appStore";
import { useMessageStore } from "@/store/messageStore";

/** Saved looks can come with lights and sound. Shared ones never do. */
type ShownLook = Look & Pick<SavedLook, "scene">;

interface LookStore {
  /** The look that's shown but not used yet. `isNew` ones are saved when they're used. */
  trying: { look: ShownLook; isNew: boolean } | null;
  /** Shows a look in the Ambient player without saving anything. Lights and sound wait until it's used. */
  tryLook: (look: ShownLook, isNew?: boolean) => void;
  /** Uses the look, with a way to undo it. */
  use: (look: ShownLook, isNew?: boolean) => void;
  keep: () => void;
  goBack: () => void;
}

/** How things were before the first preview. */
let before: Partial<AppPrefs> | null = null;
let openedAmbient = false;

const newId = () => `look-${crypto.randomUUID?.() ?? Date.now()}`;

export const useLookStore = create<LookStore>((set, get) => {
  const app = () => useAppStore.getState();
  const finish = () => {
    if (openedAmbient) app().setAmbientOpen(false);
    openedAmbient = false;
    before = null;
    set({ trying: null });
  };
  return {
    trying: null,
    tryLook: (look, isNew = false) => {
      if (before) app().tryPrefs(before);
      before ??= prefsBefore(app().currentPrefs());
      if (!app().ambientOpen) {
        openedAmbient = true;
        app().setAmbientOpen(true);
      }
      app().tryPrefs(lookPrefs(look, app(), newId()));
      set({ trying: { look, isNew } });
    },
    use: (look, isNew = false) => {
      const was = before ?? prefsBefore(app().currentPrefs());
      if (before) app().tryPrefs(before);
      const full = isNew && app().looks.length >= MAX_LOOKS;
      const saved = isNew && !full ? { looks: [...app().looks, { ...look, id: newId() }] } : {};
      app().applyPrefs({ ...lookPrefs(look, app(), newId()), ...saved });
      finish();
      const { show } = useMessageStore.getState();
      const isFull = full ? ` It isn't in your saved looks, since you have ${MAX_LOOKS} already.` : "";
      if (!look.scene) {
        show(`Now using “${look.name}”.${isFull}`, { undo: () => app().applyPrefs(was) });
        return;
      }
      void applyScene(look.scene).then(({ changed, problem, undo }) => {
        const back = () => {
          app().applyPrefs(was);
          undo();
        };
        const and = problem ? `, but your lights didn't change. ${problem}` : `${changed && `, with its ${changed}`}.`;
        show(`Now using “${look.name}”${and}${isFull}`, { undo: back });
      });
    },
    keep: () => {
      const { trying } = get();
      if (trying) get().use(trying.look, trying.isNew);
    },
    goBack: () => {
      // Saved again, in case another setting was changed during the preview
      if (before) app().applyPrefs(before);
      finish();
    },
  };
});
