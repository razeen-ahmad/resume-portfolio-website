// The chat's spending ledger: one Durable Object holding the running total, stored in its SQLite
// database. A Durable Object runs one request at a time, so two questions can't both take the last of
// the budget. The rules live in src/lib/budget.ts; this class only stores the numbers.
import { DurableObject } from 'cloudflare:workers';
import { reserve, settle, status, type LedgerStore, type Reservation } from '../lib/budget.ts';

export class ChatBudget extends DurableObject {
  private store: LedgerStore;

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env);
    const sql = ctx.storage.sql;
    sql.exec('CREATE TABLE IF NOT EXISTS totals (name TEXT PRIMARY KEY, usd REAL NOT NULL)');
    sql.exec('CREATE TABLE IF NOT EXISTS reservations (id TEXT PRIMARY KEY, amount REAL NOT NULL, at INTEGER NOT NULL)');
    this.store = {
      spent: () => sql.exec<{ usd: number }>("SELECT usd FROM totals WHERE name = 'spent'").toArray()[0]?.usd ?? 0,
      setSpent: (usd) => void sql.exec("INSERT INTO totals (name, usd) VALUES ('spent', ?) ON CONFLICT(name) DO UPDATE SET usd = excluded.usd", usd),
      reservations: () => sql.exec<{ id: string; amount: number; at: number }>('SELECT id, amount, at FROM reservations').toArray() as Reservation[],
      add: (r) => void sql.exec('INSERT INTO reservations (id, amount, at) VALUES (?, ?, ?)', r.id, r.amount, r.at),
      remove: (id) => sql.exec<{ id: string; amount: number; at: number }>('DELETE FROM reservations WHERE id = ? RETURNING id, amount, at', id).toArray()[0] as Reservation | undefined,
    };
  }

  reserve(id: string, amountUsd: number, capUsd: number): boolean {
    return reserve(this.store, id, amountUsd, capUsd, Date.now());
  }

  settle(id: string, actualUsd: number): void {
    settle(this.store, id, actualUsd);
  }

  status() {
    return status(this.store, Date.now());
  }
}
