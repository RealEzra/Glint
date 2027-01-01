import { emptyEverything, fillHistory, fillLibrary } from "@/dev/scenarios";
import type { Sim } from "@/dev/sims/types";

const group = "Data" as const;
export const DATA_SIMS: Sim[] = [
  {
    id: "data-songs", group, name: "Made-up songs in the library", about: "They can't be played.", changesData: true,
    choices: [{ id: "1200", name: "1,200" }, { id: "20000", name: "20,000" }, { id: "100000", name: "100,000" }, { id: "0", name: "None" }],
    run: (count) => fillLibrary(Number(count)),
  },
  {
    id: "data-history", group, name: "Made-up listening history", about: "Replaces the history.", changesData: true,
    choices: [{ id: "5", name: "5 years" }, { id: "1", name: "1 year" }, { id: "0.08", name: "1 month" }, { id: "15", name: "15 years" }],
    run: (years) => fillHistory(Number(years)),
  },
  { id: "data-empty", group, name: "Empty library and history", about: "Until Glint looks for music again.", changesData: true, run: emptyEverything },
];
