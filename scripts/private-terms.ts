// The private-terms list (internal names, zip code, …) never enters git. It comes from the local
// .private-terms file, or from the PRIVATE_TERMS env var on a machine that doesn't have it. With
// neither, stop: a silent pass would check nothing. Shared by every build script that checks text.
import { readFileSync, existsSync } from 'node:fs';

export function loadPrivateTerms(): string[] {
  const file = new URL('../.private-terms', import.meta.url);
  const text = existsSync(file) ? readFileSync(file, 'utf8') : process.env.PRIVATE_TERMS;
  if (!text?.trim()) {
    console.error('No private terms: add .private-terms (one per line) or set PRIVATE_TERMS. Refusing to build unchecked.');
    process.exit(1);
  }
  return text.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
}
