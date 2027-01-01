/** The phone in the demo asks the same page for the library, without a network in between. */
import { answer, openLibrary } from "@/hooks/useSharedLibrary";
import type { RemoteRequest } from "@/lib/companion/protocol";

const library = openLibrary();
const COVER = "/api/cover?id=";

async function withCover<T extends { cover: string | null }>(item: T): Promise<T> {
  if (!item.cover?.startsWith(COVER)) return item;
  const found = (await answer(library, { type: "cover", id: item.cover.slice(COVER.length) })) as { cover: string | null };
  return { ...item, cover: found.cover };
}

export async function answerPhone(request: RemoteRequest): Promise<object> {
  const said = (await answer(library, request)) as { items?: { cover: string | null }[] };
  return said.items ? { ...said, items: await Promise.all(said.items.map(withCover)) } : said;
}
