/** Moves the cover between the player bar and the Ambient player, so it looks like the same one grows and shrinks. */

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
}

const OPEN_MS = 430;
const CLOSE_MS = 380;
const SWAP_MS = 120;

/** How a square `size` wide has to look to cover a box. Scaling also scales the corners, so they're set the other way. */
export function flightStep(box: Box, size: number) {
  const scale = box.width / size;
  return {
    transform: `translate(${box.x.toFixed(2)}px, ${box.y.toFixed(2)}px) scale(${scale.toFixed(5)})`,
    borderRadius: `${(Math.min(box.radius, box.width / 2) / scale).toFixed(2)}px`,
  };
}

/** Corners can be in % or far larger than the box, which means round. */
export function readRadius(css: string, width: number): number {
  const value = Number.parseFloat(css) || 0;
  return Math.min(width / 2, css.trim().endsWith("%") ? (value / 100) * width : value);
}

function boxOf(el: HTMLElement): Box {
  const { x, y, width, height } = el.getBoundingClientRect();
  // Something scaled down also has smaller corners
  const scale = el.offsetWidth ? width / el.offsetWidth : 1;
  return { x, y, width, height, radius: readRadius(getComputedStyle(el).borderTopLeftRadius.split(" ")[0], el.offsetWidth) * scale };
}

const onScreen = ({ x, y, width, height }: Box) =>
  width > 8 && height > 8 && x + width > 0 && y + height > 0 && x < window.innerWidth && y < window.innerHeight;

let flying: { clone: HTMLElement; stop: () => void } | null = null;

/** Where the cover will be once everything around it is done appearing. */
function measureAtRest(root: HTMLElement, el: HTMLElement): Box {
  const moving = [root, ...root.querySelectorAll<HTMLElement>(".widget-switch-anim")];
  for (const m of moving) m.style.animation = "none";
  const box = boxOf(el);
  for (const m of moving) m.style.animation = "";
  return box;
}

/** Starts the flight when both covers are there. Otherwise the player just fades. */
export function flyCover(direction: "open" | "close", ambient: HTMLElement) {
  const before = flying && boxOf(flying.clone);
  flying?.stop();

  const { reduceMotion, motion } = document.documentElement.dataset;
  if (reduceMotion === "true" || motion === "minimal" || typeof ambient.animate !== "function") return;
  const large = ambient.querySelector<HTMLElement>('[data-cover-flight="ambient"]');
  const small = [...document.querySelectorAll<HTMLElement>('[data-cover-flight="bar"]')].find((el) => onScreen(boxOf(el)));
  const images = large?.querySelectorAll("img");
  const src = images?.[images.length - 1]?.currentSrc || images?.[images.length - 1]?.src;
  if (!large || !small || !src) return;

  const [smallBox, largeBox] = [boxOf(small), measureAtRest(ambient, large)];
  if (!onScreen(largeBox)) return;
  const opening = direction === "open";
  const from = before ?? (opening ? smallBox : largeBox);
  const to = opening ? largeBox : smallBox;
  const size = largeBox.width;

  const clone = document.createElement("div");
  clone.setAttribute("aria-hidden", "true");
  clone.className = "cover-flight";
  Object.assign(clone.style, { width: `${size}px`, height: `${size}px`, ...flightStep(to, size) });
  const img = document.createElement("img");
  img.src = src;
  img.alt = "";
  clone.append(img);
  document.body.append(clone);
  const hidden = [small, large, ...(large.closest(".cover-pulse")?.querySelectorAll<HTMLElement>(".cover-halo") ?? [])];
  const show = (visible: boolean) => {
    // Not visibility, because that would take the focus away from the bar's button
    for (const el of hidden) el.style.opacity = visible ? "" : "0";
  };
  show(false);

  const flight = clone.animate([flightStep(from, size), flightStep(to, size)], {
    duration: opening ? OPEN_MS : CLOSE_MS,
    easing: "cubic-bezier(0.3, 0.9, 0.3, 1)",
  });
  let timer = 0;
  const stop = () => {
    window.clearTimeout(timer);
    flight.cancel();
    clone.remove();
    show(true);
    if (flying?.clone === clone) flying = null;
  };
  // A timer, because animations of a hidden window never finish
  timer = window.setTimeout(() => {
    show(true);
    clone.animate({ opacity: [1, 0] }, { duration: SWAP_MS, fill: "forwards" });
    timer = window.setTimeout(stop, SWAP_MS);
  }, opening ? OPEN_MS : CLOSE_MS);
  flying = { clone, stop };
}
