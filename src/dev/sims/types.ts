export const GROUPS = ["Player", "Date and time", "Small surprises", "Milestones and alarms", "Jam", "Quiz and mixtapes", "Connections", "Devices", "Sound", "Screens", "Data"] as const;
export type Group = (typeof GROUPS)[number];

export interface SimInfo {
  id: string;
  group: Group;
  name: string;
  about?: string;
  /** To pick from before it runs. The first one is picked already. */
  choices?: readonly { id: string; name: string }[];
  /** To type instead. */
  input?: { type: "number" | "text" | "datetime-local"; value: string; label: string };
  /** Changes what's saved, so it needs the test data or the demo. */
  changesData?: boolean;
}

/** One button in Simulate. Runs in the main window, and throws what the person should read when it can't. */
export interface Sim extends SimInfo {
  run: (value: string) => unknown;
  /** Left out of the list where it can't work. */
  here?: () => boolean;
}
