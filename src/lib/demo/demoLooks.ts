/// <reference types="vite/client" />
/** The website's gallery of looks, for the demo's menu. */
import { type Look, LOOK_USUAL, parseLook } from "@/lib/looks";

const files = import.meta.glob<string>("../../../site/looks/*.json", { query: "?raw", import: "default", eager: true });

export const GALLERY: Look[] = Object.values(files).map(parseLook).sort((a, b) => a.name.localeCompare(b.name));
export const USUAL_LOOK: Look = { name: "Glint’s usual look", settings: LOOK_USUAL };
