// Carries a pasted job posting from the résumé page to the chat on the Ask page, with the résumé it was matched to
// (Razeen, 2026-12-28). It goes in the browser's sessionStorage, which only that tab can read, and never in the address,
// where it would reach logs and history. It's written only on the visitor's click, and reading it deletes it, so a
// refresh doesn't ask, or pay, twice. The privacy page says this: if it has to change, change the page first.
import { POSTING_CHARS } from './resume-config.ts';

/** `file`: the matched version's (versionPdf), or null for the standard résumé. */
export interface Handoff {
  posting: string;
  file: string | null;
}
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const HANDOFF_KEY = 'posting-for-ask';

/** False when the browser won't store it, such as with site data blocked: the Ask page then opens as usual. */
export function saveHandoff(store: () => Store, h: Handoff): boolean {
  try {
    store().setItem(HANDOFF_KEY, JSON.stringify(h));
    return true;
  } catch {
    return false;
  }
}

/** What was handed over, once: null the second time, and for anything a posting and a version's file can't be. */
export function takeHandoff(store: () => Store): Handoff | null {
  try {
    const s = store(); // a function, since reading window.sessionStorage itself throws when site data is blocked
    const saved = s.getItem(HANDOFF_KEY);
    s.removeItem(HANDOFF_KEY);
    const { posting, file } = JSON.parse(saved ?? 'null') ?? {};
    if (typeof posting !== 'string' || !posting.trim() || posting.length > POSTING_CHARS) return null;
    if (file !== null && !(typeof file === 'string' && /^[a-z]$/.test(file))) return null;
    return { posting, file };
  } catch {
    return null;
  }
}
