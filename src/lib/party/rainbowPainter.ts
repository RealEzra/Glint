import { setRainbowLights } from "@/lib/lights/lights";
import { cssColor, fillFor, hexColor, hueAt, paintGradient, PARTY_COLORS, turnAt } from "@/lib/party/rainbow";
import { useAppStore } from "@/store/appStore";

/**
 * Paints party mode on the page, a few times a second. That's enough for a gradient this slow, and lets the browser rest
 * in between. Each element with the accent color gets the color of the place it's at, so together they show one gradient.
 */

const TICK_MS = 200;
/** What takes the accent from the page itself changes in larger steps, because it means styling every element again. */
const ROOT_MS = 1000;
/** For the taskbar icon, visualizers and stream overlays, which fade to the next color themselves. */
const SHARED_MS = 3000;
/** Where reduced motion leaves the rainbow standing. */
const STILL_TURN = 0.62;
const WIDE_PX = 56;
const COLUMNS = 32;
const ROWS = 20;

const FILLS = ".bg-primary, .bar-glow, .cover-halo, [data-slot='slider-range']";
const WORDS = ".karaoke-word, .lyric-line[data-active='true']";
const LIT = `[class*="primary"], .m3-play-fab, [data-slot="slider-thumb"], [data-glint-logo], .party-lit, .glint-player-bar, ${FILLS}, ${WORDS}`;
const VARIABLES = ["--primary", "--party-ink", "--party-fill"];

/** The backdrop behind the Ambient player, the Karaoke page and the widget. Its bloom sits two levels below it. */
const findBackdrops = () => [...document.querySelectorAll(".backdrop-bloom")].flatMap((bloom) => bloom.parentElement?.parentElement ?? []);

function drawCanvas(canvas: HTMLCanvasElement, box: DOMRect, turn: number, kind: "dark" | "light" | "tint") {
  const key = `${kind} ${turn.toFixed(4)} ${box.x | 0} ${box.y | 0} ${box.width | 0} ${box.height | 0}`;
  if (canvas.dataset.shown === key) return;
  const ctx = canvas.getContext("2d");
  if (!ctx || !box.width) return;
  if (canvas.width !== COLUMNS) {
    canvas.width = COLUMNS;
    canvas.height = ROWS;
  }
  const image = ctx.createImageData(COLUMNS, ROWS);
  const area = { x: box.x / innerWidth, y: box.y / innerHeight, width: box.width / innerWidth, height: box.height / innerHeight };
  paintGradient(image.data, COLUMNS, ROWS, area, turn, kind);
  ctx.putImageData(image, 0, 0);
  canvas.dataset.shown = key;
}

/** The rainbow's colors for the stream overlay, which goes on with them while this window is hidden. Null while it stands still. */
export function movingRainbow() {
  const root = document.documentElement;
  return root.dataset.motion === "minimal" ? null : PARTY_COLORS[root.classList.contains("dark") ? "dark" : "light"].accent;
}

/** Starts the rainbow. The returned function gives every color back. */
function startRainbow(): () => void {
  const root = document.documentElement;
  const lit = new Set<HTMLElement>();
  let timer = 0;
  let frame = 0;
  let rootAt = 0;
  let sharedAt = 0;
  let shared = "";
  let before = useAppStore.getState().activeAccentHex;

  const offStore = useAppStore.subscribe(({ activeAccentHex, theme, uiStyle }, old) => {
    // The song's own color, to go back to later
    if (activeAccentHex !== old.activeAccentHex && activeAccentHex !== shared) {
      before = activeAccentHex;
      // Before anything else gets to see it, or it would flash on the stream overlay
      if (shared) useAppStore.getState().setActiveAccentHex(shared);
    }
    if (theme !== old.theme || uiStyle !== old.uiStyle) {
      rootAt = sharedAt = 0;
      soon();
    }
  });

  const write = (el: HTMLElement, name: string, value: string) => {
    if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value);
  };

  const paint = () => {
    const now = Date.now();
    const still = root.dataset.motion === "minimal";
    const turn = still ? STILL_TURN : turnAt(now);
    const dark = root.classList.contains("dark");
    const colors = PARTY_COLORS[dark ? "dark" : "light"];
    const middle = hueAt(0.5, 0.5, turn);

    // All measuring comes first, so the page is only laid out once
    const spots: { el: HTMLElement; box: DOMRect; fills: boolean; sings: boolean }[] = [];
    // Nobody sees the page while the Ambient player covers it
    const ambient = document.querySelector(".ambient-shell[data-state='open']");
    for (const el of document.querySelectorAll<HTMLElement>(LIT)) {
      if (ambient && !ambient.contains(el) && el.closest("[data-party-page]")) continue;
      const box = el.getBoundingClientRect();
      if (!box.width || box.bottom < 0 || box.right < 0 || box.top > innerHeight || box.left > innerWidth) continue;
      spots.push({ el, box, fills: box.width >= WIDE_PX && el.matches(FILLS), sings: el.matches(WORDS) });
    }
    const wash = document.querySelector<HTMLCanvasElement>("canvas.party-wash");
    const washBox = wash && !ambient ? wash.getBoundingClientRect() : null;
    const backdrops = findBackdrops().map((el) => ({ el, box: el.getBoundingClientRect() }));

    if (now - rootAt >= ROOT_MS) {
      rootAt = now;
      write(root, "--party-hue", String(Math.round(middle)));
    }
    for (const { el, box, fills, sings } of spots) {
      lit.add(el);
      const area = { x: box.x / innerWidth, y: box.y / innerHeight, width: box.width / innerWidth, height: box.height / innerHeight };
      const hue = hueAt(area.x + area.width / 2, area.y + area.height / 2, turn);
      write(el, "--primary", cssColor(colors.accent, hue));
      if (sings) write(el, "--party-ink", cssColor(colors.ink, hue));
      if (fills) write(el, "--party-fill", fillFor(colors.accent, area, turn));
      if (fills !== "partyWide" in el.dataset) {
        if (fills) el.dataset.partyWide = "";
        else delete el.dataset.partyWide;
      }
    }
    if (wash && washBox) drawCanvas(wash, washBox, turn, dark ? "dark" : "light");
    for (const { el, box } of backdrops) {
      let canvas = el.querySelector<HTMLCanvasElement>(":scope > canvas.party-tint");
      if (!canvas) {
        canvas = document.createElement("canvas");
        canvas.className = "party-tint";
        el.append(canvas);
      }
      drawCanvas(canvas, box, turn, "tint");
    }

    if (now - sharedAt >= SHARED_MS) {
      sharedAt = now;
      shared = hexColor(colors.accent, middle);
      if (useAppStore.getState().activeAccentHex !== shared) useAppStore.getState().setActiveAccentHex(shared);
      for (const el of lit) if (!el.isConnected) lit.delete(el);
    }
    window.clearTimeout(timer);
    // Nothing moves then, except what the song or the page itself moves
    if (!document.hidden) timer = window.setTimeout(paint, still ? ROOT_MS : TICK_MS);
  };

  /** New buttons get their place in the gradient before anyone sees them. */
  function soon() {
    if (frame || document.hidden) return;
    frame = window.requestAnimationFrame(() => {
      frame = 0;
      paint();
    });
  }

  root.dataset.party = "";
  paint();
  const changes = new MutationObserver(soon);
  changes.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "data-active", "data-state"] });
  window.addEventListener("resize", soon);
  document.addEventListener("visibilitychange", soon);

  return () => {
    window.clearTimeout(timer);
    window.cancelAnimationFrame(frame);
    changes.disconnect();
    offStore();
    window.removeEventListener("resize", soon);
    document.removeEventListener("visibilitychange", soon);
    delete root.dataset.party;
    root.style.removeProperty("--party-hue");
    for (const el of lit) {
      for (const name of VARIABLES) el.style.removeProperty(name);
      delete el.dataset.partyWide;
    }
    for (const canvas of document.querySelectorAll("canvas.party-tint")) canvas.remove();
    useAppStore.getState().setActiveAccentHex(before);
  };
}

/** Follows the party mode setting for as long as the window is open. Each window does this itself, the widget too. */
export function followPartyMode() {
  let stop = () => {};
  let on = false;
  // Starting and stopping change the store too, so this has to know the new state before that
  const look = (wanted: boolean) => {
    if (wanted === on) return;
    on = wanted;
    setRainbowLights(on);
    if (on) stop = startRainbow();
    else stop();
  };
  look(useAppStore.getState().partyMode);
  useAppStore.subscribe((s) => look(s.partyMode));
}
