/** Runs on the website's page of looks. A shared look is in the address after the #, so it's only ever read here. */
import { codeInAddress, type Look, lookCode, parseLook } from "../src/lib/looks";

const byId = (id: string) => document.getElementById(id)!;
const shared = byId("shared");
const preview = byId("sharedPreview");
const actions = byId("sharedActions");
let code = "";

async function copy(button: HTMLElement, text: string) {
  const label = button.textContent;
  let said = "Copied";
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    said = "Couldn't copy";
  }
  button.textContent = said;
  setTimeout(() => (button.textContent = label), 2000);
}

/** The frame is as large as a computer's screen, or a phone's on phones, and made smaller to fit. */
const fit = () => {
  const frame = preview.querySelector("iframe");
  if (frame) preview.style.setProperty("--scale", String(preview.clientWidth / frame.offsetWidth));
};
new ResizeObserver(fit).observe(preview);

/** The demo is Glint itself, so this is how the look really appears. */
function showPreview(look: Look) {
  const frame = document.createElement("iframe");
  frame.title = `Preview of ${look.name}`;
  frame.className = "look-frame";
  // Made from the checked look, not from what's in the address
  code = lookCode(look);
  frame.src = `./demo/?view=ambient&embed=1#look=${code}`;
  preview.replaceChildren(frame);
  fit();
}

function showShared() {
  const found = codeInAddress(location.hash);
  shared.hidden = found === null;
  preview.replaceChildren();
  if (found === null) return;
  try {
    const look = parseLook(found);
    byId("sharedName").textContent = look.name;
    byId("sharedText").textContent = look.author ? `A look for Glint by ${look.author}` : "A look for Glint";
    showPreview(look);
    actions.hidden = false;
  } catch (e) {
    byId("sharedName").textContent = "This look can't be opened";
    byId("sharedText").textContent = `${(e as Error).message} Ask for the link again, or pick a look below.`;
    actions.hidden = true;
  }
  byId("sharedName").focus({ preventScroll: true });
  shared.scrollIntoView();
}

byId("sharedCopy").addEventListener("click", (e) => void copy(e.currentTarget as HTMLElement, code));
document.addEventListener("click", (e) => {
  const target = e.target as HTMLElement;
  const button = target.closest<HTMLElement>("[data-copy]");
  if (button) void copy(button, button.dataset.copy!);
  // The look that's shown already doesn't change the address, so nothing else would happen
  const link = target.closest<HTMLAnchorElement>('a[href^="#look="]');
  if (link && link.hash === location.hash) shared.scrollIntoView();
});
window.addEventListener("hashchange", showShared);
showShared();
