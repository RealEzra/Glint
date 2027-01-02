import { FolderPlus, History, Loader2, Sparkles } from "lucide-react";
import { AnswerCard } from "@/components/foryou/AnswerWithSong";
import { CratesCard } from "@/components/foryou/Crates";
import { DailySong } from "@/components/foryou/DailySong";
import { DrawEveningCard } from "@/components/foryou/DrawEvening";
import { Evenings } from "@/components/foryou/Evenings";
import { Memories } from "@/components/foryou/Memories";
import { Moments } from "@/components/foryou/Moments";
import { MusicMapCard } from "@/components/foryou/MusicMap";
import { QuizCard } from "@/components/foryou/QuizCard";
import { WeekRecapCard } from "@/components/foryou/Recap";
import { RadioHour } from "@/components/foryou/RadioHour";
import { SmartDj } from "@/components/foryou/SmartDj";
import { tintStyle } from "@/components/foryou/tint";
import { Mixtapes } from "@/components/tape/Mixtapes";
import { useAppStore } from "@/store/appStore";
import { useExtrasStore } from "@/store/extrasStore";
import { useLibraryStore } from "@/store/libraryStore";
import { useMomentsStore } from "@/store/momentsStore";
import { useTapeStore } from "@/store/tapeStore";

/** What this page can do, for someone who has no songs in Glint yet. */
function NoSongs() {
  const navigate = useAppStore((s) => s.navigate);
  const loading = useLibraryStore((s) => s.status === "idle" || s.status === "loading" || s.status === "scanning");
  return (
    <section className="fy-card space-y-5 p-6 sm:p-9" style={tintStyle(null, "violet")}>
      <Sparkles aria-hidden className="h-9 w-9" />
      <div className="space-y-2">
        <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">Made from your music</h2>
        <p className="max-w-xl text-sm opacity-90 sm:text-base">
          Add your music folder and this page fills up: mixes where every song leads into the next, your favorite moments, and a quiz about your own songs.
        </p>
      </div>
      {loading
        ? <p role="status" className="flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" /> Looking through your music…</p>
        : <button type="button" className="fy-button fy-button-big" onClick={() => navigate({ type: "library" })}><FolderPlus /> Add music</button>}
    </section>
  );
}

export function ForYouView() {
  const tracks = useLibraryStore((s) => s.tracks);
  const hasHistory = useExtrasStore((s) => s.listeningHistory.length > 0);
  const hasMoments = useMomentsStore((s) => s.moments.length > 0);
  const hasTapes = useTapeStore((s) => s.tapes.length > 0);
  const hasSongs = tracks.length > 0;

  return (
    <div className="mx-auto max-w-7xl space-y-8 p-4 sm:p-6">
      <div className="pt-1">
        <h1 className="text-2xl font-bold tracking-tight sm:text-4xl">For you</h1>
        <p className="mt-1 text-sm text-muted-foreground">Mixes, memories and games from your own music.</p>
      </div>
      <div className="fy-top">
        {hasSongs ? <SmartDj tracks={tracks} /> : <NoSongs />}
        <WeekRecapCard />
      </div>
      {hasSongs && <DailySong tracks={tracks} />}
      {hasSongs && hasHistory && <RadioHour />}
      {hasHistory ? <><Memories /><Evenings /></> : (
        <div className="fy-empty">
          <History aria-hidden className="h-7 w-7 shrink-0 text-primary" />
          <div className="min-w-0">
            <p className="text-sm font-medium">Your memories will show up here</p>
            <p className="text-sm text-muted-foreground">Listen for a week or two, and Glint starts to look back with you. Your listening history stays on this device.</p>
          </div>
        </div>
      )}
      {(hasSongs || hasMoments) && <Moments />}
      {hasSongs && (
        <section aria-labelledby="fy-explore" className="space-y-3">
          <h2 id="fy-explore" className="px-1 text-lg font-semibold tracking-tight">Explore your library</h2>
          <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-4"><MusicMapCard /><DrawEveningCard songs={tracks.length} /><CratesCard tracks={tracks} /><AnswerCard /></div>
        </section>
      )}
      {(hasSongs || hasTapes) && <Mixtapes />}
      {hasSongs && <QuizCard tracks={tracks} />}
    </div>
  );
}
