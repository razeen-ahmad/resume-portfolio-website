// Answers reach the visitor as plain text, whatever markdown the model slipped in.
import { describe, it, expect } from 'vitest';
import { plainText } from '../src/lib/plain-text.ts';

describe('plain text', () => {
  it('turns the markdown Sonnet writes into plain text', () => {
    const md = [
      '**Where he matches**',
      '',
      '* **Java:** payments services at Amazon',
      '+ AWS, see [the résumé](https://razeenahmad.com/resume/)',
      '',
      '---',
      '',
      '## Gaps',
      '',
      'No *Kafka* or `Go` on the site. Email [hello@razeenahmad.com](mailto:hello@razeenahmad.com).',
    ].join('\n');
    expect(plainText(md)).toBe(
      [
        'Where he matches',
        '',
        '- Java: payments services at Amazon',
        '- AWS, see the résumé (https://razeenahmad.com/resume/)',
        '',
        'Gaps',
        '',
        'No Kafka or Go on the site. Email hello@razeenahmad.com.',
      ].join('\n'),
    );
  });

  it('leaves plain answers alone', () => {
    const plain = [
      'Yes. He has used C++ and Python.',
      '',
      '- 3 * 4 services, snake_case names',
      '- Email: hello@razeenahmad.com',
      '  - nested point',
      '1. First',
    ].join('\n');
    expect(plainText(plain)).toBe(plain);
  });

  it('drops code fences and quote marks but keeps their text', () => {
    expect(plainText('```\nkotlin\n```\n> quoted')).toBe('kotlin\nquoted');
  });
});
