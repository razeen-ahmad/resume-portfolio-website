// Runs after `astro build`: every block a citation can point to must land on an element of the built page,
// or an answer's link would open the right page at the wrong place. Fails the build otherwise.
import { readFileSync } from 'node:fs';
import { citable } from '../src/lib/blocks.ts';
import { content } from '../src/lib/content.ts';

const all = citable(content, new Date());
const missing = all.flatMap((b) => {
  if (!b.url) return [];
  const u = new URL(b.url);
  const html = readFileSync(`dist${u.pathname}${u.pathname.endsWith('/') ? 'index.html' : ''}`, 'utf8');
  return u.hash && !html.includes(`id="${u.hash.slice(1)}"`) ? [`${b.id} -> ${b.url}`] : [];
});
if (missing.length) {
  console.error(`Block links with no anchor on the built page:\n  ${missing.join('\n  ')}`);
  process.exit(1);
}
console.log(`block links ok (${all.filter((b) => b.url).length} checked)`);
