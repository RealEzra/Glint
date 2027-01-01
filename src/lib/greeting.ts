const NIGHT = ["Still up?", "Up late?", "One more song?"];

/** What Home says at the top. The night has its own words, a different one each day. */
export function greeting(now: Date): string {
  const hour = now.getHours();
  if (now.getMonth() === 0 && now.getDate() === 1) return "Happy New Year";
  if (hour < 5) return NIGHT[now.getDate() % NIGHT.length];
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}
