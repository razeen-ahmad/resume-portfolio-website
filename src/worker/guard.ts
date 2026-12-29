// What stands between a visitor's request and anything that costs money, for the chat and the résumé match alike: the
// body's size and shape, and a reservation against the total budget.
import type { Ledger } from './chat.ts';

/** The request's JSON, or why it was refused. A body over `maxChars` isn't parsed. */
export async function readJson(request: Request, maxChars: number): Promise<{ ok: true; body: unknown } | { ok: false; status: number; error: string }> {
  const raw = await request.text();
  if (raw.length > maxChars) return { ok: false, status: 413, error: 'That message is too long.' };
  try {
    return { ok: true, body: JSON.parse(raw) };
  } catch {
    return { ok: false, status: 400, error: 'Send a JSON object.' };
  }
}

/** Sets aside the most a request could cost before spending anything. `capUsd` is the var as written in wrangler.jsonc. */
export async function reserveBudget(ledger: Ledger, id: string, maxUsd: number, capUsd: string | undefined): Promise<'reserved' | 'full' | 'unavailable'> {
  const cap = Number(capUsd);
  try {
    return Number.isFinite(cap) && cap > 0 && (await ledger.reserve(id, maxUsd, cap)) ? 'reserved' : 'full';
  } catch {
    return 'unavailable';
  }
}
