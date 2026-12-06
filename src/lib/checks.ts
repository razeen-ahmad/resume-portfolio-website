import { Content } from './schema.ts';

// Checks that run on every build. A failure stops the build, so nothing unchecked ships.
export function checkContent(raw: unknown, privateTerms: string[] = []): { content: Content; errors: string[] } {
  const parsed = Content.safeParse(raw);
  if (!parsed.success) {
    return {
      content: undefined as never,
      errors: parsed.error.issues.map((i) => `schema: ${i.path.join('.')}: ${i.message}`),
    };
  }
  const content = parsed.data;
  const errors: string[] = [];

  // Unique ids across chapters, roles and projects.
  const seen = new Set<string>();
  for (const ch of content.timeline.chapters) {
    for (const id of [ch.id, ...ch.roles.flatMap((r) => [r.id, ...r.projects.map((p) => p.id)])]) {
      if (seen.has(id)) errors.push(`duplicate id: ${id}`);
      seen.add(id);
    }
  }

  // Nothing private: phone numbers, street addresses, other email addresses, or any term in
  // .private-terms (a local, uncommitted list: internal system names, zip code, etc.).
  const text = JSON.stringify(content);
  const allowedEmail = content.profile.contact.email.toLowerCase();
  if (/(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}/.test(text) || /(?<![\d.])\+?\d{10,11}(?![\d.])/.test(text)) {
    errors.push('private: looks like a phone number');
  }
  if (/\b\d{1,6}\s+(?:[A-Z][\w.]*\s+){1,3}(?:St|Street|Ave|Avenue|Rd|Road|Blvd|Boulevard|Dr|Drive|Ln|Lane|Ct|Court)\b/.test(text)) {
    errors.push('private: looks like a street address');
  }
  for (const m of text.match(/[\w.+-]+@[\w-]+\.[\w.]+/g) ?? []) {
    if (m.toLowerCase() !== allowedEmail) errors.push(`private: email address ${m}`);
  }
  for (const term of privateTerms) {
    if (new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text)) {
      errors.push(`private: contains a term from .private-terms`);
    }
  }
  return { content, errors };
}
