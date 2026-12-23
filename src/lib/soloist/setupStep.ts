export interface ManagedSoloistStatus {
  installed: boolean;
  binaryPath: string;
  running: boolean;
  pid: number | null;
  expired: boolean;
  lastError: string | null;
  logs: string[];
  defaultDownloadUrl: string;
}

export interface SoloistStep {
  title: string;
  detail: string;
  tone: "good" | "waiting" | "off";
  /** The one thing to do next. */
  action: "download" | "start" | "stop" | "none";
}

/** Boils the program's state and the connection's state down to one status and one next step. */
export function soloistStep(managed: ManagedSoloistStatus | null, connected: boolean, hasKey: boolean): SoloistStep {
  if (connected) {
    return {
      title: "Connected",
      detail: "Glint can see and change your Spotify queue.",
      tone: "good",
      action: managed?.running ? "stop" : "none",
    };
  }
  if (!managed) return { title: "Not connected", detail: "Start Soloist and Glint connects by itself.", tone: "off", action: "none" };
  if (managed.expired) {
    return { title: "Needs an update", detail: "This version of Soloist has expired. Download the latest one.", tone: "waiting", action: "download" };
  }
  if (managed.running) {
    return { title: "Connecting", detail: "Soloist is running. This usually takes a few seconds.", tone: "waiting", action: "stop" };
  }
  if (!managed.installed) {
    return { title: "Not set up", detail: "Download Soloist from Spotify to control your queue from Glint.", tone: "off", action: "download" };
  }
  if (!hasKey) return { title: "Almost ready", detail: "Add your Spotify API key below, then start Soloist.", tone: "waiting", action: "start" };
  return { title: "Stopped", detail: "Start Soloist to control your Spotify queue.", tone: "off", action: "start" };
}
