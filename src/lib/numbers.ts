// Numbers in a text, spelled one way so they compare: the eval checks an answer's dollar amounts and percents with
// them, and the chat checks every number in the line an answer opens with.

const UNITS: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6, b: 1e9, billion: 1e9 };
const SCALES: [number, string][] = [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
const MONEY = /\$\s?(\d[\d,]*(?:\.\d+)?)(?:\s?(k|m|b|thousand|million|billion)\b)?/gi;
const PERCENT = /(\d+(?:\.\d+)?)\s?(?:%|percent\b)/gi;

/** One spelling per dollar value, so "$150,000" and "$150K" compare equal. */
function dollars(value: number): string {
  const [size, unit] = SCALES.find(([size]) => value >= size) ?? [1, ''];
  return `$${Math.round((value / size) * 1e4) / 1e4}${unit}`;
}

/** Every $ amount and % in `text`, normalized so "$100 million", "$100M" and "$100,000,000" compare equal. */
export function moneyAndPercents(text: string): string[] {
  const found: string[] = [];
  for (const m of text.matchAll(MONEY)) {
    found.push(dollars(Number(m[1].replace(/,/g, '')) * (m[2] ? UNITS[m[2].toLowerCase()] : 1)));
  }
  for (const m of text.matchAll(PERCENT)) found.push(`${Number(m[1])}%`);
  return found;
}

/** Amounts and percents in the answer that appear nowhere in the sources (the record, the question). */
export function ungroundedNumbers(answer: string, sources: string[]): string[] {
  const known = new Set(sources.flatMap(moneyAndPercents));
  return [...new Set(moneyAndPercents(answer))].filter((n) => !known.has(n));
}

/** Every other number written in digits, such as a count or a year, with commas dropped so "1,200" and "1200" compare. */
function plainNumbers(text: string): string[] {
  return [...text.replace(MONEY, ' ').replace(PERCENT, ' ').matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => m[0].replace(/,/g, ''));
}

/**
 * For the chat's lead: its amounts and percents that appear in no source, as above, and every other number written in
 * digits ("12 years", "2019") that appears in none. Numbers spelled out in words go unchecked.
 */
export function ungroundedFigures(answer: string, sources: string[]): string[] {
  const known = new Set(sources.flatMap(plainNumbers));
  const plain = [...new Set(plainNumbers(answer))].filter((n) => !known.has(n));
  return [...ungroundedNumbers(answer, sources), ...plain];
}
