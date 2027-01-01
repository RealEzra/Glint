/** What only a hook or a component knows, noted for the dev tools' State. */
import { devEnabled } from "@/lib/dev/devState";

export const devFacts: Record<string, unknown> = {};

export function noteFact(name: string, value: unknown) {
  if (devEnabled()) devFacts[name] = value;
}
