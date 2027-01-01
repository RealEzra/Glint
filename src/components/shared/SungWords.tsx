import { type CSSProperties, Fragment, type ReactNode, useMemo, useRef } from "react";
import { useMusicPulse } from "@/hooks/useMusicPulse";
import { useAudioVisualizerStore } from "@/lib/audio/systemAudioVisualizer";
import { itemSpan, type TimelineItem } from "@/lib/lyrics/timeline";
import { hasSpacelessWords, splitWords, type SungWord, sungWords, type Word } from "@/lib/lyrics/words";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

/** Keeps syllables of one word together, and puts real spaces between words so the line wraps like plain text. */
function renderWords<T extends Word>(words: T[], render: (word: T, index: number) => ReactNode): ReactNode {
  const groups: { first: number; words: T[] }[] = [];
  words.forEach((word, i) => {
    if (i === 0 || words[i - 1].space) groups.push({ first: i, words: [] });
    groups[groups.length - 1].words.push(word);
  });
  return groups.map((group) => (
    <Fragment key={group.first}>
      {group.first > 0 && " "}
      {group.words.length === 1 ? (
        render(group.words[0], group.first)
      ) : (
        <span className={cn(!group.words.some((w) => hasSpacelessWords(w.text)) && "whitespace-nowrap")}>
          {group.words.map((word, i) => render(word, group.first + i))}
        </span>
      )}
    </Fragment>
  ));
}

/** A line that isn't being sung. It breaks in the same places as when it is. */
export function QuietWords({ text }: { text: string }) {
  if (!hasSpacelessWords(text)) return text;
  return renderWords(splitWords(text), (word, i) => <span key={i} className="inline-block">{word.text}</span>);
}

/** How strongly a word moves: more for shouted, stretched and long ones. */
function wordStyle(word: SungWord, item: TimelineItem, pace: number): CSSProperties {
  const { text } = word;
  const span = itemSpan(item);
  let emphasis = 0;
  if (/[!?！？]+$/.test(text)) emphasis += 0.45;
  if (/^[A-Z0-9'!?-]+$/.test(text) && /[A-Z]{2}/.test(text)) emphasis += 0.35;
  if (/(a{3,}|e{3,}|i{3,}|o{3,}|u{3,}|y{3,}|h{3,})/i.test(text)) emphasis += 0.3;
  if (word.endMs - word.startMs >= 750) emphasis += 0.2;
  return {
    "--w-start": ((word.startMs - item.timeMs) / span).toFixed(4),
    "--w-span": Math.max(0.0001, (word.endMs - word.startMs) / span).toFixed(4),
    "--w-energy": `min(2.4, ${(pace + emphasis).toFixed(2)} * var(--lift))`,
    "--w-stretch": `min(2.3, ${(0.55 + emphasis * 1.35).toFixed(2)} * var(--lift))`,
  } as CSSProperties;
}

/** The volume decides how much words bounce, or the music itself while Glint hears it. */
function useLift(calm: boolean): string {
  const volume = usePlayerStore((s) => s.volumePercent) / 100;
  const listening = useAudioVisualizerStore((s) => s.active);
  const reacts = useAppStore((s) => s.pulseStrength > 0 && s.ambientMotion && s.animationPreset !== "minimal");
  const size = calm ? 0.68 : 1;
  if (listening && reacts) return `calc((0.3 + var(--energy, 0) * 1.1) * ${size})`;
  return (volume <= 0 ? 0.08 : (0.18 + Math.pow(Math.min(1, volume), 1.35) * 1.65) * size).toFixed(2);
}

/** The words of the current line, which light up as they're sung. An element around them has --line-progress. */
export function SungWords({ item, playing, calm = false, glow = false }: { item: TimelineItem; playing: boolean; calm?: boolean; glow?: boolean }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  useMusicPulse(ref, playing);
  const lift = useLift(calm);
  const words = useMemo(() => sungWords(item), [item]);
  const perSecond = words.length / Math.max(0.5, (item.endMs - item.timeMs) / 1000);
  const pace = perSecond >= 3.2 ? 1.25 : perSecond <= 1.4 ? 0.85 : 1;

  return (
    <span ref={ref} className="contents" style={{ "--lift": lift } as CSSProperties}>
      {glow && (
        <span aria-hidden className="lyric-glow">
          {renderWords(words, (word, i) => <span key={i} data-text={word.text} className="lyric-glow-word" />)}
        </span>
      )}
      {renderWords(words, (word, i) => (
        <span key={i} className="karaoke-word inline-block" style={wordStyle(word, item, pace)}>{word.text}</span>
      ))}
    </span>
  );
}
