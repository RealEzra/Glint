import { useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { LyricsResult } from "@/lib/lyrics/lrclib";
import { translateLines } from "@/lib/lyrics/translate";
import { useMessageStore } from "@/store/messageStore";
import { useTranslationStore } from "@/store/translationStore";

/** Skipping through songs shouldn't send each one. */
const WAIT_MS = 1200;

const linesOf = (lyrics: LyricsResult) =>
  lyrics.syncedLines.length > 0 ? lyrics.syncedLines.map((l) => l.text) : (lyrics.plainLyrics ?? "").split("\n");

/** An error that every song runs into is only announced once. */
let announced = "";

/**
 * A translation for each line, from the server in Settings. Nothing is sent unless `visible`.
 * `original` is translated and `shown` is what's on screen, which differs for lyrics in Latin letters.
 */
export function useTranslated(original: LyricsResult | null | undefined, shown: LyricsResult | null | undefined, visible: boolean) {
  const { on, server, apiKey, target } = useTranslationStore();
  const lines = useMemo(() => (original ? linesOf(original) : []), [original]);
  const enabled = visible && on && Boolean(server) && lines.some((l) => /\p{L}/u.test(l));

  const { data, error, isFetching, refetch } = useQuery({
    // Saved on this device, so the API key isn't part of it
    queryKey: ["translated-lyrics", server, target, lines],
    queryFn: async ({ signal }) => {
      await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
      signal.throwIfAborted();
      return translateLines(lines, { server, apiKey, target }, signal);
    },
    enabled,
    staleTime: Infinity,
    // The server may be on this computer
    networkMode: "always",
    retry: false,
  });

  const failed = enabled && error ? (error instanceof Error ? error.message : String(error)) : null;
  useEffect(() => {
    if (data) announced = "";
    if (!failed || failed === announced) return;
    announced = failed;
    useMessageStore.getState().showError(failed);
  }, [failed, data]);

  const translations = useMemo(() => {
    if (!enabled || !data || !shown) return null;
    const found = new Map(data);
    const pairs = linesOf(shown).flatMap((text, i): [string, string][] => {
      const translated = found.get(lines[i]);
      return translated ? [[text, translated]] : [];
    });
    return pairs.length > 0 ? new Map(pairs) : null;
  }, [enabled, data, shown, lines]);

  return { translations, target, server, error: failed, isFetching: enabled && isFetching, retry: () => void refetch() };
}
