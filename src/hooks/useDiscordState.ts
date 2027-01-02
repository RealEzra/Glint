import { useQuery } from "@tanstack/react-query";
import { invoke } from "@/lib/ipc";

/** What Discord did with the current song. The last two are for while there should be a button to join the Jam. */
export type DiscordState = "idle" | "missing" | "refused" | "shown" | "with-button" | "without-button";

/** Asks again every 2 seconds while it's `on`. */
export function useDiscordState(on: boolean): DiscordState {
  const { data } = useQuery({
    queryKey: ["discord-state"],
    queryFn: () => invoke<DiscordState>("get_discord_state"),
    enabled: on,
    refetchInterval: 2000,
    staleTime: 0,
  });
  return data ?? "idle";
}
