import type { LyricsResult } from "@/lib/lyrics/lrclib";
import type { ListeningRecord } from "@/store/extrasStore";

export interface DemoTrack {
  id: string;
  uri: string;
  title: string;
  artist: string;
  album: string;
  sourceApp: string;
  durationMs: number;
  coverUrl: string;
  bpm: number;
  lyrics: Array<{ timeMs: number; text: string }>;
}

function makeCoverSvg(
  c1: string,
  c2: string,
  c3: string,
  label: string,
  accentRing: string
): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
    <defs>
      <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${c1}"/>
        <stop offset="52%" stop-color="${c2}"/>
        <stop offset="100%" stop-color="${c3}"/>
      </linearGradient>
      <radialGradient id="glow" cx="35%" cy="30%" r="65%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.32"/>
        <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="512" height="512" fill="url(#bg)"/>
    <rect width="512" height="512" fill="url(#glow)"/>
    <circle cx="256" cy="240" r="138" fill="none" stroke="${accentRing}" stroke-width="10" stroke-opacity="0.72"/>
    <circle cx="256" cy="240" r="96" fill="none" stroke="#ffffff" stroke-width="3" stroke-opacity="0.35"/>
    <circle cx="256" cy="240" r="42" fill="${accentRing}" fill-opacity="0.88"/>
    <text x="256" y="446" text-anchor="middle" fill="#ffffff" fill-opacity="0.88" font-family="Segoe UI, system-ui, sans-serif" font-size="28" font-weight="800" letter-spacing="6">${label}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export const DEMO_TRACKS: DemoTrack[] = [
  {
    id: "demo-midnight-drive",
    uri: "demo:track:midnight-drive",
    title: "Midnight Telemetry",
    artist: "Neon Arcade",
    album: "Afterhours Synth",
    sourceApp: "Spotify",
    durationMs: 214_000,
    bpm: 118,
    coverUrl: makeCoverSvg("#0b1026", "#6d28d9", "#ec4899", "AFTERHOURS", "#38bdf8"),
    lyrics: [
      { timeMs: 1_500, text: "City lights blur past the dashboard glass" },
      { timeMs: 6_000, text: "Chasing frequencies through the midnight static" },
      { timeMs: 11_000, text: "Every bassline paints the horizon violet" },
      { timeMs: 16_000, text: "Turn the dial up, let the neon breathe" },
      { timeMs: 21_500, text: "Holding steady on an endless open road" },
      { timeMs: 27_000, text: "Synced in rhythm with the pulse of the city" },
      { timeMs: 32_500, text: "Watch the waveform climb into the sky" },
      { timeMs: 38_000, text: "No destination, just the glow and the groove" },
      { timeMs: 44_000, text: "Midnight telemetry guiding every mile" },
      { timeMs: 50_000, text: "Stay right here until the morning fades in" },
    ],
  },
  {
    id: "demo-emerald-echo",
    uri: "demo:track:emerald-echo",
    title: "Emerald Echoes",
    artist: "Kairo & The Drift",
    album: "Glass Canopy",
    sourceApp: "TIDAL",
    durationMs: 196_000,
    bpm: 104,
    coverUrl: makeCoverSvg("#052e16", "#059669", "#0f766e", "CANOPY", "#34d399"),
    lyrics: [
      { timeMs: 1_500, text: "Raindrops tapping on a frosted windowpane" },
      { timeMs: 6_500, text: "Warm analog chords drifting through the room" },
      { timeMs: 12_000, text: "Emerald echoes bouncing off the glass" },
      { timeMs: 17_500, text: "Every note lands soft like summer rain" },
      { timeMs: 23_000, text: "Spin the vinyl slow and let the evening settle" },
      { timeMs: 29_000, text: "Floating weightless in a sea of green and gold" },
      { timeMs: 35_000, text: "No rush at all when the melody leads" },
      { timeMs: 41_000, text: "Breathe it in, let the chorus carry on" },
    ],
  },
  {
    id: "demo-solar-flare",
    uri: "demo:track:solar-flare",
    title: "Golden Hour Horizon",
    artist: "Solstice Club",
    album: "Amber Waves",
    sourceApp: "Apple Music",
    durationMs: 228_000,
    bpm: 124,
    coverUrl: makeCoverSvg("#451a03", "#d97706", "#e11d48", "SOLSTICE", "#fbbf24"),
    lyrics: [
      { timeMs: 1_500, text: "Sunlight melting down the coastal highway" },
      { timeMs: 6_000, text: "Amber sky reflecting off the ocean tide" },
      { timeMs: 11_000, text: "Hands out the window catching warm evening air" },
      { timeMs: 16_500, text: "Golden hour burning bright across the stereo" },
      { timeMs: 22_000, text: "Feel the kick drum lift us off the ground" },
      { timeMs: 27_500, text: "We don't need to slow this moment down" },
      { timeMs: 33_000, text: "Turn the volume up and sing along" },
    ],
  },
  {
    id: "demo-deep-current",
    uri: "demo:track:deep-current",
    title: "Deep Current",
    artist: "Aether Wave",
    album: "Pelagic",
    sourceApp: "VLC",
    durationMs: 205_000,
    bpm: 96,
    coverUrl: makeCoverSvg("#082f49", "#0284c7", "#312e81", "PELAGIC", "#22d3ee"),
    lyrics: [
      { timeMs: 1_500, text: "Beneath the surface where the static disappears" },
      { timeMs: 7_000, text: "Deep current pulling gently through the dark" },
      { timeMs: 13_000, text: "Sub-bass ripples glowing blue and silver" },
      { timeMs: 19_000, text: "Lost in the calm between every single beat" },
      { timeMs: 25_000, text: "Weightless motion, crystal clear and bright" },
      { timeMs: 31_000, text: "Drifting forward on a quiet midnight tide" },
    ],
  },
];

export function getDemoLyrics(trackName: string, artistName: string): LyricsResult | null {
  const lowerT = trackName.toLowerCase().trim();
  const lowerA = artistName.toLowerCase().trim();
  const found = DEMO_TRACKS.find(
    (t) => t.title.toLowerCase() === lowerT && t.artist.toLowerCase() === lowerA
  );
  if (!found) return null;
  return {
    id: 999_000 + DEMO_TRACKS.indexOf(found),
    trackName: found.title,
    artistName: found.artist,
    instrumental: false,
    syncedLines: found.lyrics,
    plainLyrics: found.lyrics.map((l) => l.text).join("\n"),
  };
}

export function buildDemoListeningHistory(): ListeningRecord[] {
  const entries: ListeningRecord[] = [];
  const now = Date.now();
  const dayMs = 86_400_000;
  // Deterministic realistic 14-day listening curve
  const dailyCounts = [3, 5, 2, 6, 4, 8, 7, 3, 5, 9, 6, 4, 7, 5];
  const preferredHours = [9, 11, 14, 16, 19, 20, 21, 22, 23];

  let idx = 0;
  for (let d = 13; d >= 0; d--) {
    const count = dailyCounts[13 - d];
    for (let k = 0; k < count; k++) {
      const t = DEMO_TRACKS[(idx * 3 + k) % DEMO_TRACKS.length];
      const date = new Date(now - d * dayMs);
      const hr = preferredHours[(idx + k * 2) % preferredHours.length];
      date.setHours(hr, (k * 11 + idx * 7) % 60, 0, 0);
      entries.push({
        trackId: t.id,
        name: t.title,
        artist: t.artist,
        albumArt: t.coverUrl,
        durationMs: t.durationMs,
        playedAt: Math.min(now - 60_000, date.getTime()),
      });
      idx++;
    }
  }
  return entries.sort((a, b) => b.playedAt - a.playedAt);
}
