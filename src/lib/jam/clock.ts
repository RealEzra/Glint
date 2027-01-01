/** Computer clocks are often a few seconds off. This works out the server's time from how long its answers take. */
export class JamClock {
  private samples: { offset: number; trip: number }[] = [];

  /** `sent` and `received` are this computer's time, `server` is the server's in between. */
  add(sent: number, server: number, received: number) {
    const trip = received - sent;
    if (trip < 0 || trip > 10_000) return;
    this.samples = [...this.samples, { offset: server - (sent + received) / 2, trip }].slice(-8);
  }

  /** A first guess, for before anything was measured. */
  guess(server: number, received: number) {
    if (this.samples.length === 0) this.samples = [{ offset: server - received, trip: 10_000 }];
  }

  /** This computer woke up or its clock was set, so older answers say nothing. */
  reset() {
    this.samples = this.samples.map((s) => ({ ...s, trip: 10_000 }));
  }

  /** From the quickest answer, which leaves the least room for error. */
  get offset(): number {
    if (this.samples.length === 0) return 0;
    return this.samples.reduce((best, s) => (s.trip <= best.trip ? s : best)).offset;
  }
}
