// Stands in for the Workers runtime's `cloudflare:workers` module under vitest, which runs in Node.
// Only what src/worker imports. The ledger's rules are tested through src/lib/budget.ts.
export class DurableObject {
  constructor(
    protected ctx: unknown,
    protected env: unknown,
  ) {}
}
