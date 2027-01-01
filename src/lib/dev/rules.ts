/** What the dev tools change about the app's answers, such as a command that fails or takes long. Empty unless someone simulates. */
export type Rule = { fail?: unknown; answer?: (args: Record<string, unknown>, command: string) => unknown; slowMs?: number };

const rules = new Map<string, { which: RegExp; rule: Rule }>();

/** The newest rule that fits counts. */
export function setRule(id: string, which: RegExp | null, rule: Rule = {}) {
  rules.delete(id);
  if (which) rules.set(id, { which, rule });
}

export const clearRules = () => rules.clear();

export async function callRule<T>(command: string, ask: () => Promise<T>, args: unknown = {}): Promise<T> {
  const found = [...rules.values()].reverse().filter((r) => r.which.test(command)).map((r) => r.rule);
  const slow = Math.max(0, ...found.map((r) => r.slowMs ?? 0));
  if (slow) await new Promise((next) => setTimeout(next, slow));
  const rule = found.find((r) => "fail" in r || r.answer);
  if (rule && "fail" in rule) throw rule.fail;
  return rule?.answer ? ((await rule.answer((args ?? {}) as Record<string, unknown>, command)) as T) : ask();
}
