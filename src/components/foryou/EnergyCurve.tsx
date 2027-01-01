import type { DjSong } from "@/lib/foryou/smartDj";

const HEIGHT = 100;
const PAD = 10;

/** A smooth line through points that never swings past them. */
function smoothLine(points: [number, number][]): string {
  return points
    .map(([x, y], i) => {
      if (i === 0) return `M${x} ${y}`;
      const [px, py] = points[i - 1];
      const middle = (px + x) / 2;
      return `C${middle} ${py} ${middle} ${y} ${x} ${y}`;
    })
    .join("");
}

/** How the energy moves from song to song. */
export function EnergyCurve({ songs, playing }: { songs: DjSong[]; playing: number }) {
  if (songs.length < 2) return null;
  const step = 100 / songs.length;
  const points = songs.map((s, i): [number, number] => [step * (i + 0.5), PAD + (1 - s.energy) * (HEIGHT - PAD * 2)]);
  const ends: [number, number][] = [[0, points[0][1]], ...points, [100, points[points.length - 1][1]]];
  const line = smoothLine(ends);
  const third = Math.max(1, Math.floor(songs.length / 3));
  const average = (list: DjSong[]) => list.reduce((sum, s) => sum + s.energy, 0) / list.length;
  const change = average(songs.slice(-third)) - average(songs.slice(0, third));
  const words = change > 0.15 ? "rises" : change < -0.15 ? "falls" : "ends about where it began";
  return (
    <figure className="space-y-1" role="img" aria-label={`Energy over ${songs.length} songs: ${words}.`}>
      <div className="relative h-20">
        <svg aria-hidden viewBox={`0 0 100 ${HEIGHT}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
          <path d={`${line}L100 ${HEIGHT}L0 ${HEIGHT}Z`} fill="currentColor" opacity="0.14" />
          <path d={line} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinecap="round" />
        </svg>
        {points.map(([x, y], i) => (
          <span
            key={i}
            aria-hidden
            title={songs[i].track.title}
            className="fy-dot"
            data-playing={i === playing || undefined}
            style={{ left: `${x}%`, top: `${y}%` }}
          />
        ))}
      </div>
      <figcaption aria-hidden className="flex justify-between text-xs opacity-75">
        <span>Start</span>
        <span>Energy, compared with your other songs</span>
        <span>End</span>
      </figcaption>
    </figure>
  );
}
