import { WifiOff } from "lucide-react";
import { usePlayerStore } from "@/store/playerStore";

/** Whether the web player can't reach Glint on the computer. With Soloist, it gets the music without Glint. */
export const useReconnecting = () => usePlayerStore((s) => s.connectionLost && s.soloistStatus !== "connected");

/** Web player: says when Glint on the computer can't be reached. It goes away by itself. */
export function ReconnectingNotice() {
  const lost = useReconnecting();
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 top-[calc(1.75rem+var(--safe-top,0px))] z-[70] flex justify-center px-4">
      {lost && (
        <p className="solid-panel flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold shadow-2xl">
          <WifiOff className="h-4 w-4 text-primary" />
          Reconnecting…
        </p>
      )}
    </div>
  );
}
