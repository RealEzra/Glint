import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Download, Loader2, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatHour } from "@/lib/history/types";
import { CARD_HEIGHT, CARD_WIDTH, type Covers, drawCard, loadCovers } from "@/lib/history/yearCards";
import { type CardId, cardsFor, describeCard, reviewYear, yearLabel, yearsPlayed } from "@/lib/history/yearReview";
import { saveFile } from "@/lib/saveFile";
import { useExtrasStore } from "@/store/extrasStore";

const TAB_LABELS: Record<CardId, string> = { overview: "Overview", artists: "Artists", songs: "Songs", habits: "Habits" };
const NO_COVERS: Covers = new Map();

/** Not every browser can share, and some share only text. */
function canShareImages(): boolean {
  try {
    return navigator.canShare?.({ files: [new File([], "card.png", { type: "image/png" })] }) ?? false;
  } catch {
    return false;
  }
}

/** Pictures of a year's listening. Mount it only while it's open. */
export function YearReviewDialog({ onClose }: { onClose: () => void }) {
  // The plays from when it opened, so a card doesn't change while someone looks at it
  const [history] = useState(() => useExtrasStore.getState().listeningHistory);
  const years = useMemo(() => yearsPlayed(history), [history]);
  const [year, setYear] = useState(years[0] ?? new Date().getFullYear());
  const review = useMemo(() => reviewYear(history, year), [history, year]);
  const cards = cardsFor(review);
  const [picked, setPicked] = useState<CardId>("overview");
  const card = cards.includes(picked) ? picked : "overview";
  const [covers, setCovers] = useState(NO_COVERS);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ text: string; failed?: boolean } | null>(null);
  const [canShare] = useState(canShareImages);

  useEffect(() => {
    let current = true;
    void loadCovers(review.topSongs).then((loaded) => current && setCovers(loaded));
    return () => {
      current = false;
    };
  }, [review]);

  useEffect(() => {
    if (canvas.current && review.plays > 0) drawCard(canvas.current, card, review, covers);
  }, [card, review, covers]);

  const withImage = async (use: (name: string, image: Blob) => Promise<string | null>, failed: string) => {
    setStatus(null);
    setBusy(true);
    try {
      const image = await new Promise<Blob | null>((resolve) => canvas.current!.toBlob(resolve, "image/png"));
      if (!image) throw new Error("The picture couldn't be made.");
      const done = await use(`glint-${review.year}-${card}.png`, image);
      if (done) setStatus({ text: done });
    } catch (err) {
      console.warn("Year card failed:", err);
      setStatus({ text: failed, failed: true });
    } finally {
      setBusy(false);
    }
  };

  const save = () =>
    withImage(async (name, image) => ((await saveFile(name, image)) ? "Card saved." : null), "The card wasn't saved. Try another folder.");

  const share = () =>
    withImage(async (name, image) => {
      try {
        await navigator.share({ files: [new File([image], name, { type: "image/png" })] });
      } catch (err) {
        // Closing the share window isn't a problem
        if ((err as Error).name !== "AbortError") throw err;
      }
      return null;
    }, "Sharing didn't work. Save the card instead.");

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[92vh] w-[calc(100%-2rem)] max-w-md flex-col overflow-y-auto rounded-xl p-5 sm:p-6">
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>Your year in review: {yearLabel(review)}</DialogTitle>
          <DialogDescription>Save any card as a picture. Cards are made on this device, and nothing is uploaded.</DialogDescription>
        </DialogHeader>
        {cards.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">Play a few songs to see your year here.</p>
        ) : (
          <>
            <Tabs
              value={card}
              onValueChange={(id) => {
                setPicked(id as CardId);
                setStatus(null);
              }}
            >
              <TabsList aria-label="Cards" className="flex w-full">
                {cards.map((id) => <TabsTrigger key={id} value={id} className="flex-1 px-2">{TAB_LABELS[id]}</TabsTrigger>)}
              </TabsList>
              {/* One canvas for every card, so it's always there to draw on and save */}
              <TabsContent value={card} tabIndex={-1}>
                <canvas
                  ref={canvas}
                  width={CARD_WIDTH}
                  height={CARD_HEIGHT}
                  role="img"
                  aria-label={describeCard(card, review, formatHour)}
                  className="mx-auto block max-h-[58vh] max-w-full rounded-2xl"
                />
              </TabsContent>
            </Tabs>
            <div className="flex items-center gap-2">
              {years.length > 1 && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm" aria-label={`Year: ${year}`}>{year} <ChevronDown /></Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="min-w-32">
                    <DropdownMenuRadioGroup
                      value={String(year)}
                      onValueChange={(y) => {
                        setYear(Number(y));
                        setStatus(null);
                      }}
                    >
                      {years.map((y) => <DropdownMenuRadioItem key={y} value={String(y)}>{y}</DropdownMenuRadioItem>)}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              <div className="ml-auto flex gap-2">
                {canShare && <Button variant="outline" size="sm" disabled={busy} onClick={() => void share()}><Share2 /> Share</Button>}
                <Button size="sm" disabled={busy} onClick={() => void save()}>
                  {busy ? <Loader2 className="animate-spin" /> : <Download />} Save image
                </Button>
              </div>
            </div>
            <p role="status" className={status?.failed ? "text-sm text-destructive" : "text-sm text-muted-foreground empty:hidden"}>{status?.text}</p>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
