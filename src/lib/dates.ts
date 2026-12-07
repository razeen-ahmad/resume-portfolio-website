// Dates in the career record: how they display, and how long a period lasted. Durations are
// computed here, so no answer (the MCP's, later the chatbot's) has to count months itself.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface Period {
  start: string; // YYYY-MM, or YYYY when only the year is known
  end?: string; // none means it continues to the present
}

// "2024-01" → "Jan 2024"; a year alone stays as it is; no end date means "Present".
const fmt = (d: string) => (d.length === 4 ? d : `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`);

export const period = (p: Period) => (p.end === p.start ? fmt(p.start) : `${fmt(p.start)} – ${p.end ? fmt(p.end) : 'Present'}`);

// Months as consecutive numbers, so they can be subtracted: Dec 2023 + 1 = Jan 2024.
const monthNumber = (ym: string) => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1;
const currentMonth = (now: Date) => now.getUTCFullYear() * 12 + now.getUTCMonth();
const hasMonth = (d: string) => d.length === 7;

/** True if both dates have a month, so the period's months can be counted. */
export const countable = (p: Period) => hasMonth(p.start) && (p.end === undefined || hasMonth(p.end));

/** "Dec 2026": the month `now` falls in, which every duration ending in the present is counted to. */
export const monthOf = (now: Date) => `${MONTHS[now.getUTCMonth()]} ${now.getUTCFullYear()}`;

// The months a period covers, start and end month both included: Aug–Dec 2023 is 5 months.
// Undefined when a date is a year alone, which is too coarse to count.
function monthsIn(p: Period, now: Date): number[] | undefined {
  if (!countable(p)) return undefined;
  const from = monthNumber(p.start);
  const to = p.end ? monthNumber(p.end) : currentMonth(now);
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
}

/** How many months a period lasted, start and end month both included. Undefined if a date is a year alone. */
export const monthCount = (p: Period, now: Date) => monthsIn(p, now)?.length;

/**
 * Months covered by any of the periods, each month counted once. A promotion month ends one role and
 * starts the next, so this can be a month less than the roles' counts added up. Throws if a period
 * has a year alone, rather than leave it out of the total.
 */
export function monthsCovered(periods: Period[], now: Date): number {
  const months = new Set<number>();
  for (const p of periods) {
    const m = monthsIn(p, now);
    if (!m) throw new Error(`can't count months in ${period(p)}: it needs YYYY-MM dates`);
    for (const x of m) months.add(x);
  }
  return months.size;
}

/** From the earliest start to the latest end; no end if any period continues. */
export const spanOf = (periods: Period[]): Period => ({
  start: periods.map((p) => p.start).sort()[0],
  end: periods.some((p) => !p.end) ? undefined : periods.map((p) => p.end!).sort().at(-1),
});

/** 28 → "2 years 4 months"; 5 → "5 months"; 12 → "1 year". */
export function duration(months: number): string {
  const part = (n: number, unit: string) => (n ? `${n} ${unit}${n === 1 ? '' : 's'}` : '');
  return [part(Math.floor(months / 12), 'year'), part(months % 12, 'month')].filter(Boolean).join(' ') || '0 months';
}
