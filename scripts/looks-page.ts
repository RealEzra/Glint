/** Fills the website's gallery of looks from site/looks/*.json. */
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type Look, lookCode, parseLook } from "../src/lib/looks";

const folder = resolve(import.meta.dir, "../site/looks");
const SLOT = "<!-- LOOKS -->";

export interface GalleryLook {
  id: string;
  look: Look;
}

export function readGallery(): GalleryLook[] {
  return readdirSync(folder)
    .filter((file) => file.endsWith(".json"))
    .sort()
    .map((file) => ({ id: file.slice(0, -".json".length), look: parseLook(readFileSync(join(folder, file), "utf8")) }));
}

/** Names come from pull requests. */
const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/&#38;/g, "&amp;").replace(/&#60;/g, "&lt;").replace(/&#62;/g, "&gt;").replace(/&#34;/g, "&quot;");

function card({ id, look }: GalleryLook): string {
  const [name, code] = [escape(look.name), lookCode(look)];
  return `<li class="look glass-card">
            <img src="./looks/${id}.webp" width="1280" height="800" loading="lazy" decoding="async" alt="Glint's player with the look ${name}" />
            <div class="look-text">
              <h3>${name}</h3>
              <p>by ${escape(look.author ?? "someone")}</p>
              <div class="look-actions">
                <button type="button" class="btn btn-primary btn-sm" data-copy="${code}">Copy code</button>
                <a class="btn btn-glass btn-sm" href="#look=${code}">Preview</a>
              </div>
            </div>
          </li>`;
}

export function buildLooksPage(template: string, looks: GalleryLook[]): string {
  if (!template.includes(SLOT)) throw new Error(`looks.html has no ${SLOT}`);
  // A function, since $ has a meaning in replacement text
  return template.replace(SLOT, () => looks.map(card).join("\n          "));
}
