// The chat's spending cap. Every question reserves its worst-case cost before anything is called
// (gateMaxUsd plus answerMaxUsd, computed from the caps), and settles with what it actually cost; a
// question that would take the total past the cap isn't answered.
// Reserving first means questions arriving together can't overshoot. The ledger's state lives in a
// Durable Object (src/worker/budget.ts); the rules live here so they can be tested alone.

/** A reservation never settled (the Worker died mid-answer) counts as spent in full after this long. */
export const RESERVATION_TTL_MS = 10 * 60_000;

export interface Reservation {
  id: string;
  amount: number;
  at: number; // ms since epoch
}

/** Where the ledger keeps its numbers. The Durable Object stores them in SQLite; tests use memory. */
export interface LedgerStore {
  spent(): number;
  setSpent(usd: number): void;
  reservations(): Reservation[];
  add(r: Reservation): void;
  remove(id: string): Reservation | undefined;
}

// Unsettled reservations past their time count as spent: the conservative reading of a lost answer.
function expire(store: LedgerStore, now: number) {
  for (const r of store.reservations()) {
    if (now - r.at > RESERVATION_TTL_MS) {
      store.remove(r.id);
      store.setSpent(store.spent() + r.amount);
    }
  }
}

/** Reserves `amount`; false (and nothing reserved) when spent plus open reservations would pass the cap. */
export function reserve(store: LedgerStore, id: string, amount: number, capUsd: number, now: number): boolean {
  expire(store, now);
  const committed = store.spent() + store.reservations().reduce((sum, r) => sum + r.amount, 0);
  if (committed + amount > capUsd) return false;
  store.add({ id, amount, at: now });
  return true;
}

/**
 * Records what a question really cost and frees its reservation. The true cost is recorded even if it
 * passed the reservation (it shouldn't). An expired reservation was already counted in full, so it's left alone.
 */
export function settle(store: LedgerStore, id: string, actualUsd: number): void {
  if (store.remove(id)) store.setSpent(store.spent() + Math.max(actualUsd, 0));
}

export function status(store: LedgerStore, now: number) {
  expire(store, now);
  return { spentUsd: store.spent(), reservedUsd: store.reservations().reduce((sum, r) => sum + r.amount, 0) };
}

/** An in-memory store, for tests and for reasoning about the rules. */
export function memoryStore(): LedgerStore {
  let spent = 0;
  const open = new Map<string, Reservation>();
  return {
    spent: () => spent,
    setSpent: (usd) => (spent = usd),
    reservations: () => [...open.values()],
    add: (r) => open.set(r.id, r),
    remove: (id) => {
      const r = open.get(id);
      open.delete(id);
      return r;
    },
  };
}
