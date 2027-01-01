/** A computer that's asleep or gone may never answer, and the browser alone would wait for minutes. */
export async function fetchWithin(ms: number, url: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** One missed answer is common on Wi-Fi, so it takes this many in a row. */
const MISSES_UNTIL_LOST = 2;

/** Decides when a screen has lost Glint on the computer. */
export class ConnectionWatch {
  private misses = 0;
  private lost = false;

  constructor(private readonly onChange: (lost: boolean) => void) {}

  answered() {
    this.misses = 0;
    this.set(false);
  }

  missed() {
    this.misses++;
    if (this.misses >= MISSES_UNTIL_LOST) this.set(true);
  }

  private set(lost: boolean) {
    if (lost === this.lost) return;
    this.lost = lost;
    this.onChange(lost);
  }
}
