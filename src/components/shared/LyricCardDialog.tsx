import { useEffect, useState } from "react";
import { Check, Copy, Download, Share2 } from "lucide-react";
import { Segmented } from "@/components/settings/controls";
import { LyricVideo, useVideoConfig } from "@/components/shared/LyricVideo";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useLyrics } from "@/hooks/useLyrics";
import { cardFileName, fitText } from "@/lib/lyrics/lyricCard";
import { buildTimeline } from "@/lib/lyrics/timeline";
import { canShareImages, saveFile, shareImage } from "@/lib/saveFile";
import { cn } from "@/lib/utils";
import { useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";

interface LyricCardDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type CardTheme = "glass" | "midnight" | "sunset" | "emerald";

const CARD_THEMES: { id: CardTheme; label: string; bg: [string, string]; glow: string }[] = [
  { id: "glass", label: "Deep Indigo", bg: ["#1e1b4b", "#09090b"], glow: "#6366f1" },
  { id: "emerald", label: "Emerald", bg: ["#064e3b", "#09090b"], glow: "#10b981" },
  { id: "sunset", label: "Sunset", bg: ["#881337", "#1e1b4b"], glow: "#fb7185" },
  { id: "midnight", label: "Minimal", bg: ["#18181b", "#09090b"], glow: "#71717a" },
];

export function LyricCardDialog({ open, onOpenChange }: LyricCardDialogProps) {
  const track = usePlayerStore((s) => s.track);
  const { data: lyrics } = useLyrics(track, open && Boolean(track));

  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [cardTheme, setCardTheme] = useState<CardTheme>("glass");
  const [exporting, setExporting] = useState(false);
  const [canShare] = useState(canShareImages);
  const [kind, setKind] = useState<"card" | "video">("card");
  const videoConfig = useVideoConfig(open);

  useEffect(() => {
    setSelectedIndices([]);
  }, [track?.id, open]);

  const syncedLines = (lyrics?.syncedLines ?? []).map((l) => l.text.trim()).filter((t) => t && t !== "♪");
  const lines =
    syncedLines.length > 0
      ? syncedLines
      : (lyrics?.plainLyrics ?? "")
          .split(/\r?\n/)
          .map((t) => t.trim())
          .filter((t) => t && t !== "♪");

  // A video needs to know when the lines are sung
  const timed = buildTimeline(lyrics?.syncedLines ?? [], track?.durationMs ?? 0).filter((i) => i.kind === "lyric");
  const canFilm = videoConfig !== null && timed.length === lines.length;

  const toggleIndex = (idx: number) => {
    setSelectedIndices((prev) => {
      if (prev.includes(idx)) return prev.filter((i) => i !== idx);
      if (prev.length >= 4) return [...prev.slice(1), idx];
      return [...prev, idx].sort((a, b) => a - b);
    });
  };

  const chosenLines = selectedIndices.map((i) => lines[i]).filter(Boolean);
  const themeDef = CARD_THEMES.find((t) => t.id === cardTheme) ?? CARD_THEMES[0];

  const renderCardCanvas = async (): Promise<HTMLCanvasElement | null> => {
    if (!track || chosenLines.length === 0) return null;
    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1080;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    const grad = ctx.createLinearGradient(0, 0, 1080, 1080);
    grad.addColorStop(0, themeDef.bg[0]);
    grad.addColorStop(1, themeDef.bg[1]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1080, 1080);

    ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
    ctx.strokeStyle = "rgba(255, 255, 255, 0.18)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(72, 72, 936, 936, 44);
    ctx.fill();
    ctx.stroke();

    if (track.coverUrl) {
      await new Promise<void>((resolve) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
          ctx.save();
          ctx.beginPath();
          ctx.roundRect(128, 128, 128, 128, 22);
          ctx.clip();
          ctx.drawImage(img, 128, 128, 128, 128);
          ctx.restore();
          resolve();
        };
        img.onerror = () => resolve();
        img.src = track.coverUrl!;
      });
    }

    ctx.fillStyle = "#ffffff";
    ctx.font = "700 36px system-ui, sans-serif";
    ctx.fillText(track.title.slice(0, 34), 284, 184);

    ctx.fillStyle = "rgba(255,255,255,0.72)";
    ctx.font = "500 28px system-ui, sans-serif";
    ctx.fillText(track.artist.slice(0, 42), 284, 228);

    ctx.fillStyle = "#ffffff";
    const font = (size: number) => `700 ${size}px system-ui, sans-serif`;
    const { size, rows } = fitText(chosenLines, (text, px) => {
      ctx.font = font(px);
      return ctx.measureText(text).width;
    });
    ctx.font = font(size);
    for (const row of rows) ctx.fillText(row.text, 128, row.y);

    ctx.fillStyle = "rgba(255,255,255,0.55)";
    ctx.font = "600 22px system-ui, sans-serif";
    ctx.fillText("Glint", 128, 946);
    return canvas;
  };

  /** `failed` is what to say when it didn't work. */
  const withImage = async (use: (image: Blob, name: string) => Promise<string | null>, failed: string) => {
    if (!track || chosenLines.length === 0) return;
    setExporting(true);
    try {
      const canvas = await renderCardCanvas();
      const image = canvas && (await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png")));
      if (!image) throw new Error("The picture couldn't be made.");
      const done = await use(image, cardFileName(track.title));
      if (done) useMessageStore.getState().show(done);
    } catch (err) {
      console.warn("Lyric card failed:", err);
      useMessageStore.getState().showError(failed);
    } finally {
      setExporting(false);
    }
  };

  const handleDownloadPng = () =>
    withImage(async (image, name) => ((await saveFile(name, image)) ? "Lyric card saved" : null), "The card wasn't saved. Try another folder.");

  const handleShare = () => withImage(async (image, name) => (await shareImage(name, image), null), "Sharing didn't work. Save the card instead.");

  const handleCopyImage = async () => {
    if (typeof ClipboardItem === "undefined" || typeof navigator.clipboard?.write !== "function") {
      useMessageStore.getState().showError("Copying images isn’t supported here — use Download PNG instead.");
      return;
    }
    await withImage(async (image) => {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": image })]);
      return "Copied lyric card to clipboard";
    }, "Couldn’t copy image — try Download PNG instead.");
  };

  const colors = (
    <div className="flex items-center gap-1.5">
      {CARD_THEMES.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => setCardTheme(t.id)}
          className={cn("h-6 w-6 rounded-full border-2 cursor-pointer", cardTheme === t.id ? "border-primary scale-110" : "border-transparent")}
          style={{ background: `linear-gradient(135deg, ${t.bg[0]}, ${t.bg[1]})` }}
          title={t.label}
        />
      ))}
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Share2 className="h-4 w-4 text-primary" />
            Share a lyric card
          </DialogTitle>
          <DialogDescription>{canFilm && kind === "video" ? "Select 1–4 lines for a video of 10 to 15 seconds, without sound." : "Select 1–4 lines to export a frosted-glass PNG card."}</DialogDescription>
        </DialogHeader>

        {!track || lines.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">
            Play a track with lyrics to create a lyric card.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              {canFilm && <Segmented label="What to make" options={[{ id: "card", label: "Picture" }, { id: "video", label: "Video" }]} value={kind} onChange={setKind} />}
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Pick 1–4 Lines ({selectedIndices.length}/4)
              </p>
              <ScrollArea className="h-72 rounded-xl border p-2">
                <div className="space-y-1">
                  {lines.map((line, idx) => {
                    const selected = selectedIndices.includes(idx);
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => toggleIndex(idx)}
                        className={cn(
                          "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer",
                          selected ? "bg-primary/20 text-foreground font-medium" : "text-muted-foreground hover:bg-accent"
                        )}
                      >
                        <span className="line-clamp-2">{line}</span>
                        {selected && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
                      </button>
                    );
                  })}
                </div>
              </ScrollArea>
            </div>

            {canFilm && kind === "video" ? <LyricVideo config={videoConfig} items={selectedIndices.map((i) => timed[i])} song={track} look={themeDef}>{colors}</LyricVideo> : <div className="flex flex-col justify-between gap-3">
              <div
                className="flex flex-1 flex-col justify-between rounded-2xl border border-white/15 p-5 text-white shadow-xl"
                style={{ background: `linear-gradient(135deg, ${themeDef.bg[0]}, ${themeDef.bg[1]})` }}
              >
                <div className="flex items-center gap-3">
                  {track.coverUrl && (
                    <img src={track.coverUrl} alt="" className="h-10 w-10 rounded-lg object-cover shadow" />
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold">{track.title}</p>
                    <p className="truncate text-xs text-white/70">{track.artist}</p>
                  </div>
                </div>
                <div className="my-4 space-y-2">
                  {chosenLines.length === 0 ? (
                    <p className="text-sm text-white/45 italic">Select 1–4 lines to see them here.</p>
                  ) : (
                    chosenLines.map((l, i) => <p key={i} className="text-base font-bold leading-snug">{l}</p>)
                  )}
                </div>
                <p className="text-xs text-white/50">Glint</p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                {colors}
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button size="sm" variant="secondary" disabled={chosenLines.length === 0 || exporting} onClick={handleCopyImage}>
                    <Copy className="h-3.5 w-3.5" />
                    Copy image
                  </Button>
                  {canShare && (
                    <Button size="sm" variant="secondary" disabled={chosenLines.length === 0 || exporting} onClick={handleShare}>
                      <Share2 className="h-3.5 w-3.5" />
                      Share
                    </Button>
                  )}
                  <Button size="sm" disabled={chosenLines.length === 0 || exporting} onClick={handleDownloadPng}>
                    <Download className="h-3.5 w-3.5" />
                    Download PNG
                  </Button>
                </div>
              </div>
            </div>}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
