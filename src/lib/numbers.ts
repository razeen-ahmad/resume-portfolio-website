// Dollar amounts and percents in a text, spelled one way so they compare: the eval checks an answer's numbers
// with them, and the chat checks the line an answer opens with.

const UNITS: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6, b: 1e9, billion: 1e9 };
const SCALES: [number, string][] = [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']];

/** One spelling per dollar value, so "$150,000" and "$150K" compare equal. */
function dollars(value: number): string {
  const [size, unit] = SCALES.find(([size]) => value >= size) ?? [1, ''];
  return `$${Math.round((value / size) * 1e4) / 1e4}${unit}`;
}

/** Every $ amount and % in `text`, normalized so "$100 million", "$100M" and "$100,000,000" compare equal. */
export function moneyAndPercents(text: string): string[] {
  const found: string[] = [];
  for (const m of text.matchAll(/\$\s?(\d[\d,]*(?:\.\d+)?)(?:\s?(k|m|b|thousand|million|billion)\b)?/gi)) {
    found.push(dollars(Number(m[1].replace(/,/g, '')) * (m[2] ? UNITS[m[2].toLowerCase()] : 1)));
  }
  for (const m of text.matchAll(/(\d+(?:\.\d+)?)\s?(?:%|percent\b)/gi)) found.push(`${Number(m[1])}%`);
  return found;
}

/** Amounts and percents in the answer that appear nowhere in the sources (the record, the question). */
export function ungroundedNumbers(answer: string, sources: string[]): string[] {
  const known = new Set(sources.flatMap(moneyAndPercents));
  return [...new Set(moneyAndPercents(answer))].filter((n) => !known.has(n));
}
