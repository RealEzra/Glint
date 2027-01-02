/** Runs on the website's page for a mixtape. The tape is in the address after the #, so it's only ever read here. */
import { SIDE_NAMES, type Mixtape, tapeFile } from "../src/lib/tape/mixtape";
import { dataInTapeLink, readTapeData } from "../src/lib/tape/tapeLink";

const byId = (id: string) => document.getElementById(id)!;
/** Everything from the link is put in as text, never as HTML. */
const make = (tag: string, text: string, className = "") => Object.assign(document.createElement(tag), { textContent: text, className });
const minutes = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

function show(tape: Mixtape, data: string) {
  byId("title").textContent = tape.label || "A mixtape for you";
  byId("lead").textContent = tape.note ? `“${tape.note}”` : "Someone made you a mixtape.";
  byId("label").textContent = tape.label || "Untitled";
  byId("minutes").textContent = String(tape.minutes);
  byId("tape").style.setProperty("--tape", tape.color);
  byId("sides").replaceChildren(...tape.sides.flatMap((side, i) => {
    if (side.length === 0) return [];
    const list = document.createElement("ol");
    for (const { title, artist, durationMs } of side) {
      const song = document.createElement("li");
      const names = document.createElement("span");
      names.append(make("strong", title), make("span", artist));
      song.append(names, ...(durationMs > 0 ? [make("time", minutes(durationMs))] : []));
      list.append(song);
    }
    const part = make("section", "", "tape-side");
    part.append(make("h2", `Side ${SIDE_NAMES[i]}`), list);
    return [part];
  }));
  // Made from what was checked, and not from the address
  (byId("open") as HTMLAnchorElement).href = `glint://tape#${data}`;
  byId("open").addEventListener("click", () => (byId("help").hidden = false));
  byId("save").addEventListener("click", () => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([tapeFile(tape)], { type: "application/json" }));
    link.download = `${tape.label.replace(/[^\p{L}\p{N}\p{M}]+/gu, " ").trim().slice(0, 60) || "mixtape"}.glint-tape.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  });
  byId("found").hidden = false;
}

async function look() {
  byId("found").hidden = true;
  if (location.hash.length < 2) return;
  const data = dataInTapeLink(location.hash);
  try {
    if (!data) throw new Error("This link isn't complete. Ask for it again, or for the mixtape as a file.");
    show(await readTapeData(data, 0, "shared"), data);
  } catch (problem) {
    byId("title").textContent = "This mixtape can't be read";
    byId("lead").textContent = (problem as Error).message;
  }
}
addEventListener("hashchange", () => void look());
void look();
