// The career content, built from content/*.yaml by `npm run content`. Lookups over it live in
// lookups.ts, which doesn't load this file, so the content checks can use them before it exists.
import raw from '../../generated/content.json' with { type: 'json' };
import type { Content } from './schema.ts';

export const content = raw as Content;
