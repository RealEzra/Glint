import { useEffect, useRef, useState } from "react";
import { InBackdrop } from "@/components/party/InBackdrop";
import { Met } from "@/components/party/Met";
import { useReducedMotion } from "@/lib/motion";
import { bringsRainbow } from "@/lib/party/eggs";
import { isSkyHidden } from "@/lib/party/freeSky";
import { useSummon } from "@/lib/party/summon";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

/** A faint rainbow over the song that follows one about rain. */
export function Rainbow({ open }: { open: boolean }) {
  const calm = useAppStore((s) => s.animationPreset === "minimal");
  const reduced = useReducedMotion();
  const id = usePlayerStore((s) => s.track?.id);
  const title = usePlayerStore((s) => s.track?.title);
  const last = useRef<{ id: string; title: string } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  useEffect(() => {
    // Players often report nothing for a moment between songs
    if (!id || !title || last.current?.id === id) return;
    setOver(bringsRainbow(last.current?.title, title) ? id : null);
    last.current = { id, title };
  }, [id, title]);
  useSummon("rainbow", () => setOver(id ?? null));
  if (!open || calm || reduced || !id || over !== id) return null;
  return <Arch key={id} onGone={() => setOver(null)} />;
}

function Arch({ onGone }: { onGone: () => void }) {
  const [front] = useState(isSkyHidden);
  return (
    <InBackdrop front={front}>
      <div aria-hidden data-front={front} className="party-over">
        <Met id="rainbow" />
        <div className="party-rainbow" onAnimationEnd={onGone} />
      </div>
    </InBackdrop>
  );
}
