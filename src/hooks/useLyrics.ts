import { useEffect, useMemo, useState } from "react";
import { invoke } from "@/lib/ipc";
import { useQuery } from "@tanstack/react-query";
import { noteFact } from "@/lib/dev/facts";
import { fakesMusic } from "@/lib/dev/simulating";
import { getDemoLyrics } from "@/lib/demo/demoData";
import { getDemoLibraryLyrics } from "@/lib/demo/demoLibrary";
import { COMPUTER_WAIT_MS, type ComputerLyrics, isSameSong } from "@/lib/lyrics/computerLyrics";
import { canReadSongFiles, readSongLyrics } from "@/lib/local/songFile";
import { pickLyrics, readLocalLyrics } from "@/lib/lyrics/localLyrics";
import { fetchLyrics } from "@/lib/lyrics/lrclib";
import { findSong, readChosen, shiftLyrics } from "@/lib/lyrics/songLyrics";
import { rememberWords } from "@/lib/lyrics/wordStore";
import { isAndroidRuntime, isDemoMode, isMainWindow } from "@/lib/runtime";
import { readSongNames } from "@/lib/songName";
import { type CompanionTrack, usePlayerStore } from "@/store/playerStore";
import { useSongLyricsStore } from "@/store/songLyricsStore";

type Track = CompanionTrack | null | undefined;

/** Songs without lyrics are looked up again after this, since people add them all the time. */
const MISSING_FOR_MS = 24 * 60 * 60 * 1000;

/** Lyrics from this device: what someone picked for the song, or its own file. */
function useOwnLyrics(track: Track, enabled: boolean) {
  const song = useSongLyricsStore((s) => findSong(s.songs, track));
  const chosen = song?.lyrics ?? null;

  // Local songs use their path as the queue ID
  const localActive = usePlayerStore((s) => s.localActive);
  const path = localActive && canReadSongFiles() ? track?.queueUid : undefined;
  const readsFile = Boolean(enabled && path && !chosen);

  const local = useQuery({
    queryKey: ["local-lyrics", path],
    queryFn: async () => readLocalLyrics(await readSongLyrics(path!)),
    enabled: readsFile,
    // Files can be edited, so look again each time lyrics are opened
    staleTime: 0,
    networkMode: "always",
    retry: false,
  });
  return {
    chosen,
    offsetMs: song?.offsetMs ?? 0,
    fromFile: readsFile ? local.data ?? null : null,
    isReading: readsFile && local.isLoading,
  };
}

/** The web player: what the computer knows about this song. */
function useComputerLyrics(track: Track, enabled: boolean) {
  const shared = usePlayerStore((s) => s.computerLyrics);
  const ours = enabled && shared && track && isSameSong(shared, track) ? shared : null;
  const missing = Boolean(enabled && track && !ours && shared !== undefined);

  // The computer may still be on the last song, but don't wait for it forever
  const [gaveUpOn, setGaveUpOn] = useState<string | null>(null);
  const id = track?.id;
  useEffect(() => {
    if (!missing || !id) return;
    const timer = window.setTimeout(() => setGaveUpOn(id), COMPUTER_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [missing, id]);
  return { ours, isWaiting: missing && gaveUpOn !== id };
}

/** `ask` is off where nobody opened the lyrics: then LRCLIB isn't asked, but lyrics it gave before still show. */
export function useLyrics(track: Track, enabled = true, ask = true) {
  const rawArtist = track?.artist?.split(/,\s*|;\s*/)[0]?.trim() ?? "";
  const artistName = rawArtist.toLowerCase() === "unknown artist" ? "" : rawArtist;

  const { chosen, fromFile, isReading, ...own } = useOwnLyrics(track, enabled);
  // What's picked on this screen wins over the computer
  const { ours: computer, isWaiting } = useComputerLyrics(track, enabled && !chosen);

  // Nothing is sent to LRCLIB when the song brings its own synced lyrics
  const needsOnline = !chosen && !isReading && !isWaiting && !fromFile?.syncedLines.length && !computer?.final;

  // Without an artist, the title has to name one, as "Artist - Song" does
  const canAsk = Boolean(track?.id && track.title && (artistName || readSongNames(track.title, "", track.album).length > 0));

  const online = useQuery({
    // Some players only know the length a moment later, and then the lyrics that fit can be told apart
    queryKey: ["lyrics", track?.id, track?.title, artistName, ...(track?.durationMs ? [] : ["no length"])],
    queryFn: () =>
      ((isDemoMode() || fakesMusic()) && (getDemoLyrics(track!.title, artistName) ?? getDemoLibraryLyrics(track!.title, artistName))) ||
      fetchLyrics({
        trackName: track!.title,
        artistName,
        albumName: track!.album || undefined,
        durationMs: track!.durationMs,
      }),
    enabled: Boolean(enabled && ask && needsOnline && canAsk),
    staleTime: (query) => (query.state.data ? Infinity : MISSING_FOR_MS),
    retry: 1,
  });

  const localData = fromFile ?? computer?.lyrics ?? null;
  const onlineData = needsOnline ? online.data : null;
  const offsetMs = own.offsetMs + (computer?.offsetMs ?? 0);
  const data = useMemo(
    () => shiftLyrics(chosen ? readChosen(chosen) : pickLyrics(localData, onlineData), offsetMs),
    [chosen, localData, onlineData, offsetMs]
  );
  const isHidden = chosen ? chosen.source === "none" : Boolean(computer?.hidden);
  useEffect(() => {
    if (enabled) noteFact("lyrics", { title: track?.title, from: chosen ? `chosen (${chosen.source})` : data ? data.source ?? "LRCLIB" : null, lines: data?.syncedLines.length ?? 0, plain: Boolean(data?.plainLyrics), instrumental: data?.instrumental, offsetMs, hidden: isHidden, askedOnline: needsOnline && ask, online: online.status, problem: online.error?.message });
  });
  // Search finds songs by these words later
  const keeps = enabled && (isMainWindow() || isAndroidRuntime() || isDemoMode());
  useEffect(() => {
    if (keeps && track?.title && (data || isHidden)) rememberWords(track, isHidden ? null : data);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keeps, track?.id, data, isHidden]);
  return {
    data,
    // Untimed lyrics from the file can show while LRCLIB is asked for timed ones
    isLoading: !data && (isReading || isWaiting || (needsOnline && online.isLoading)),
    /** LRCLIB couldn't be asked, so there may still be lyrics. */
    isError: !data && needsOnline && online.isError,
    retry: () => void online.refetch(),
    /** The person chose to show none. */
    isHidden,
  };
}

/** Desktop: shares this computer's lyrics for the playing song with the web player and the Car Thing. */
export function useShareLyrics() {
  const track = usePlayerStore((s) => s.track);
  const shares = isMainWindow();
  const { chosen, offsetMs, fromFile, isReading } = useOwnLyrics(track, shares);
  const title = track?.title;
  const artist = track?.artist ?? "";

  useEffect(() => {
    if (!shares || !title || isReading) return;
    const lyrics: ComputerLyrics = {
      title,
      artist,
      lyrics: chosen ? readChosen(chosen) : fromFile,
      final: Boolean(chosen || fromFile?.syncedLines.length),
      hidden: chosen?.source === "none",
      offsetMs,
    };
    invoke("sync_lyrics", { lyrics }).catch(() => {});
  }, [shares, title, artist, chosen, offsetMs, fromFile, isReading]);
}
