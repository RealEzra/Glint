/** The addresses that chat tools open. src-tauri/src/stream.rs reads them. */
import type { StreamCommand } from "@/lib/companion/protocol";

export interface ChatCommand {
  id: StreamCommand;
  /** What viewers could type. It's set in the chat tool, so this is only a suggestion. */
  example: string;
  label: string;
  /** What the link takes from the message. */
  needs?: "user" | "text";
}

export const CHAT_COMMANDS: ChatCommand[] = [
  { id: "song", example: "!song", label: "Current song" },
  { id: "previous", example: "!lastsong", label: "Previous song" },
  { id: "next", example: "!nextsong", label: "Next song" },
  { id: "request", example: "!sr", label: "Request a song", needs: "text" },
  { id: "requests", example: "!requests", label: "List the requests" },
  { id: "remove", example: "!wrongsong", label: "Take back your last request", needs: "user" },
  { id: "skip", example: "!skip", label: "Skip the song" },
];

export type ChatTool = "streamerbot" | "other";

/** Streamer.bot fills in its own variables. For other tools, people swap the words in capitals for theirs. */
const FIELDS: Record<ChatTool, { text: string; user: string }> = {
  streamerbot: { text: "%rawInputUrlEncoded%", user: "%userName%" },
  other: { text: "MESSAGE", user: "VIEWER" },
};

/** The name has to come last. */
export function chatLink(origin: string, key: string, { id, needs }: ChatCommand, tool: ChatTool): string {
  const { text, user } = FIELDS[tool];
  return `${origin}/api/stream/${id}?key=${key}${needs === "text" ? `&text=${text}` : ""}${needs ? `&user=${user}` : ""}`;
}
