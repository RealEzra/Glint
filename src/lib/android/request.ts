const TIMEOUT_MS = 30_000;

let nextRequest = 1;

/** Android answers slow requests with an event, so the page never waits on the bridge. */
export function request<T>(event: string, start: (id: number) => void, read: (detail: any) => T): Promise<T> {
  return new Promise((resolve, reject) => {
    const id = nextRequest++;
    const finish = () => {
      window.removeEventListener(event, onEvent);
      window.clearTimeout(timer);
    };
    const onEvent = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.id !== id) return;
      finish();
      try {
        resolve(read(detail));
      } catch (err) {
        reject(err);
      }
    };
    const timer = window.setTimeout(() => {
      finish();
      reject(new Error("Android took too long to answer."));
    }, TIMEOUT_MS);
    window.addEventListener(event, onEvent);
    start(id);
  });
}
