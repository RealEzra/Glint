import { PAGE_SIZE, type RemotePage } from "./protocol";

export interface PagesState<T> extends RemotePage<T> {
  /** The first answer is here. */
  ready: boolean;
  /** The computer is still reading its library. */
  loading: boolean;
  error: string;
}

/** How long the computer gets to read more of its library. */
const LOOK_AGAIN_MS = 1500;
/** A remote or a dial that's held goes through rows quickly, so the next ones are asked for this early. */
const AHEAD = 15;

/** A long list from the computer, one page at a time. */
export class RemotePages<T> {
  state: PagesState<T> = { items: [], total: 0, ready: false, loading: false, error: "" };
  private busy = false;
  private stopped = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly ask: (offset: number, limit: number) => Promise<RemotePage<T> & { loading?: boolean }>,
    private readonly onChange: (state: PagesState<T>) => void
  ) {}

  /** Asks for the first page, or again after an error. */
  start() {
    void this.load(this.state.items.length);
  }

  /** Call this with the row that someone is at. */
  near(row: number) {
    const { items, total, ready } = this.state;
    if (ready && items.length < total && row >= items.length - AHEAD) void this.load(items.length);
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  private async load(offset: number) {
    if (this.busy || this.stopped) return;
    this.busy = true;
    let next: PagesState<T>;
    try {
      const page = await this.ask(offset, PAGE_SIZE);
      const items = offset > 0 ? [...this.state.items, ...page.items] : page.items;
      // An empty page means that the library got smaller meanwhile
      next = { items, total: page.items.length > 0 ? page.total : items.length, ready: true, loading: page.loading ?? false, error: "" };
    } catch (e) {
      next = { ...this.state, error: e instanceof Error ? e.message : String(e) };
    }
    this.busy = false;
    if (this.stopped) return;
    if (next.loading && next.items.length === 0) this.timer = setTimeout(() => this.start(), LOOK_AGAIN_MS);
    this.state = next;
    this.onChange(next);
  }
}
