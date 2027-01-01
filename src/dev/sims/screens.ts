import { type Part, useDevScreen } from "@/components/dev/devScreen";
import type { DemoSurface } from "@/components/demo/DemoSwitcher";
import type { Sim } from "@/dev/sims/types";
import { beginSimulation, endSimulation, simulations } from "@/lib/dev/simulating";
import { isDemoMode, isTauriRuntime } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";

const LAYOUTS: { id: DemoSurface; name: string }[] = [
  { id: "mobile", name: "Phone" }, { id: "deskthing", name: "Car Thing" }, { id: "tv", name: "TV" }, { id: "obs", name: "Stream overlay" },
];

const group = "Screens" as const;
export const SCREEN_SIMS: Sim[] = [
  {
    id: "layout", group, name: "Show Glint as", about: "With what plays now.", choices: LAYOUTS,
    run: (surface) => {
      beginSimulation({ id: "layout", name: LAYOUTS.find((l) => l.id === surface)?.name ?? "Layout", stop: () => useDevScreen.setState({ surface: null }) });
      useDevScreen.setState({ surface: surface as DemoSurface, inQuiz: false });
    },
  },
  {
    id: "android", group, name: "Show the Android app", about: "In a new tab of the demo, with made-up answers from the phone.",
    here: () => isDemoMode() && !isTauriRuntime(),
    run: () => {
      const url = new URL(window.location.href);
      url.searchParams.set("android", "1");
      url.hash = "";
      if (!window.open(url, "glint-android", "width=412,height=892")) throw new Error("The browser didn't let the window open.");
    },
  },
  {
    id: "crash", group, name: "Something breaks", about: "The page and the player try once more by themselves after a second.",
    choices: [
      { id: "page", name: "The page, once" }, { id: "page-always", name: "The page, every time" },
      { id: "player", name: "The player, once" }, { id: "player-always", name: "The player, every time" },
      { id: "everything", name: "All of Glint, once" },
    ],
    run: (what) => {
      // Or it would cover what breaks
      useAppStore.getState().setAmbientOpen(false);
      const part = what.replace("-always", "") as Part;
      const mend = () => useDevScreen.setState({ broken: null });
      mend();
      if (what !== part) {
        beginSimulation({ id: "crash", name: `${part === "page" ? "The page" : "The player"} breaks every time`, stop: mend });
        useDevScreen.setState({ broken: part });
        return;
      }
      endSimulation("crash");
      useDevScreen.setState({ broken: part });
      setTimeout(() => useDevScreen.getState().broken === part && !simulations().some((s) => s.id === "crash") && mend(), 300);
    },
  },
];
