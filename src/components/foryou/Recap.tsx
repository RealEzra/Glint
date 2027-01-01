import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Image as Picture, Loader2, Share2, X } from "lucide-react";
import { useTint } from "@/components/foryou/tint";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToday } from "@/hooks/useToday";
import { drawWeekCard, WEEK_CARD_HEIGHT, WEEK_CARD_WIDTH } from "@/lib/foryou/weekCard";
import { compareWeeks, describeRecap, isRecapTime, lastFullWeek, recapWeek, shortLength, type WeekRecap, weekdayName, weekLabel } from "@/lib/foryou/weekRecap";
import { dayToText } from "@/lib/history/statsRange";
import type { ListeningRecord } from "@/lib/history/types";
import { loadCovers } from "@/lib/history/yearCards";
import { count } from "@/lib/history/yearReview";
import { canShareImages, saveFile, shareImage } from "@/lib/saveFile";
import { cn } from "@/lib/utils";
import { useExtrasStore } from "@/store/extrasStore";
import { useForYouStore } from "@/store/forYouStore";

/** The last week, from Monday to Sunday. */
function useRecap(): WeekRecap | null {
  const history: ListeningRecord[] = useExtrasStore((s) => s.listeningHistory);
  const today = useToday();
  return useMemo(() => recapWeek(history, lastFullWeek(today)), [history, today]);
}

/** The recap as a picture to save or share. */
function RecapDialog({ recap, onClose }: { recap: WeekRecap; onClose: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ text: string; failed?: boolean } | null>(null);
  const [canShare] = useState(canShareImages);

  useEffect(() => {
    let current = true;
    if (canvas.current) drawWeekCard(canvas.current, recap, new Map());
    void loadCovers([...recap.topSongs, ...(recap.newFind ? [recap.newFind] : [])]).then((covers) => {
      if (current && canvas.current) drawWeekCard(canvas.current, recap, covers);
    });
    return () => {
      current = false;
    };
  }, [recap]);

  const withImage = async (use: (name: string, image: Blob) => Promise<string | null>, failed: string) => {
    setStatus(null);
    setBusy(true);
    try {
      const image = await new Promise<Blob | null>((resolve) => canvas.current!.toBlob(resolve, "image/png"));
      if (!image) throw new Error("The picture couldn't be made.");
      const done = await use(`glint-week-${dayToText(recap.monday)}.png`, image);
      if (done) setStatus({ text: done });
    } catch (err) {
      console.warn("Week card failed:", err);
      setStatus({ text: failed, failed: true });
    } finally {
      setBusy(false);
    }
  };
  const save = () =>
    withImage(async (name, image) => ((await saveFile(name, image)) ? "Card saved." : null), "The card wasn't saved. Try another folder.");
  const share = () =>
    withImage(async (name, image) => {
      await shareImage(name, image);
      return null;
    }, "Sharing didn't work. Save the card instead.");

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Your week as a picture</DialogTitle>
          <DialogDescription>It's made on this device, and nothing is uploaded.</DialogDescription>
        </DialogHeader>
        <canvas ref={canvas} width={WEEK_CARD_WIDTH} height={WEEK_CARD_HEIGHT} role="img" aria-label={describeRecap(recap)} className="mx-auto block max-h-[58vh] max-w-full rounded-2xl" />
        <div className="flex items-center justify-between gap-2">
          <p role="status" className={cn("text-sm", status?.failed ? "text-destructive" : "text-muted-foreground")}>{status?.text}</p>
          <div className="flex gap-2">
            {canShare && <Button variant="outline" size="sm" disabled={busy} onClick={() => void share()}><Share2 /> Share</Button>}
            <Button size="sm" disabled={busy} onClick={() => void save()}>{busy ? <Loader2 className="animate-spin" /> : <Download />} Save image</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Fact({ label, name, detail, cover }: { label: string; name: string; detail?: string; cover?: string }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white/15">
        {cover ? <img src={cover} alt="" className="h-full w-full object-cover" /> : "♪"}
      </span>
      <div className="min-w-0">
        <p className="text-xs opacity-80">{label}</p>
        <p className="truncate text-sm font-semibold">{name}</p>
        {detail && <p className="truncate text-xs opacity-80">{detail}</p>}
      </div>
    </div>
  );
}

function RecapCard({ recap, wide, onDismiss }: { recap: WeekRecap; wide?: boolean; onDismiss?: () => void }) {
  const [open, setOpen] = useState(false);
  const [song] = recap.topSongs;
  const tint = useTint(song?.albumArt, "blue");
  const most = Math.max(1, ...recap.byDay);
  const compared = compareWeeks(recap);
  return (
    <section aria-labelledby="fy-week" className={cn("fy-card relative grid content-start gap-5 p-5 sm:p-6", wide && "sm:grid-cols-2")} style={tint}>
      <div className="space-y-4">
        <div>
          <h2 id="fy-week" className="text-lg font-bold tracking-tight">Your week in music</h2>
          <p className="text-sm opacity-85">{weekLabel(recap.monday)}</p>
        </div>
        <div>
          <p className="text-4xl font-extrabold tracking-tight">{shortLength(recap.totalMs)}</p>
          {compared && <p className="mt-1 text-sm opacity-90">{compared}</p>}
        </div>
        <div aria-hidden className="grid h-24 grid-cols-7 gap-1.5">
          {recap.byDay.map((ms, i) => (
            <div key={i} title={`${weekdayName(i)}: ${shortLength(ms)}`} className="flex h-full flex-col gap-1 text-center text-xs">
              <span className="flex min-h-0 flex-1 items-end">
                <span className="block w-full rounded-md bg-white" style={{ height: `${Math.max(5, (ms / most) * 100)}%`, opacity: ms === most ? 0.95 : 0.4 }} />
              </span>
              <span className="opacity-85">{weekdayName(i, "narrow")}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="flex min-w-0 flex-col justify-between gap-5">
        <div className="grid gap-3.5">
          {song && <Fact label="Top song" name={song.name} detail={`${song.artist ? `${song.artist} · ` : ""}${count(song.plays, "play")}`} cover={song.albumArt} />}
          {recap.topArtist && (
            <Fact label="Top artist" name={recap.topArtist.name} detail={count(recap.topArtist.plays, "play")} cover={recap.topSongs.find((s) => s.artist === recap.topArtist!.name)?.albumArt} />
          )}
          {recap.newFind && <Fact label="New find" name={recap.newFind.name} detail={recap.newFind.artist} cover={recap.newFind.albumArt} />}
        </div>
        <div><button type="button" className="fy-button-soft" onClick={() => setOpen(true)}><Picture /> Save as a picture</button></div>
      </div>
      {onDismiss && (
        <button type="button" className="fy-icon-button absolute right-3 top-3" aria-label="Hide this week's recap" title="Hide" onClick={onDismiss}><X /></button>
      )}
      {open && <RecapDialog recap={recap} onClose={() => setOpen(false)} />}
    </section>
  );
}

export function WeekRecapCard() {
  const recap = useRecap();
  return recap && <RecapCard recap={recap} />;
}

/** On Home for the first days of a new week, until it's closed. */
export function HomeRecap() {
  const today = useToday();
  const recap = useRecap();
  const closed = useForYouStore((s) => s.closedRecap);
  const close = useForYouStore((s) => s.closeRecap);
  if (!recap || !isRecapTime(today) || closed === recap.monday) return null;
  return <RecapCard recap={recap} wide onDismiss={() => close(recap.monday)} />;
}
