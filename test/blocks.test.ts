// What an answer can cite: every block of content, its id, and where the site shows it.
import { describe, it, expect } from 'vitest';
import { blockIndex, blocks, citable, factBlocks, skillGroupId } from '../src/lib/blocks.ts';
import { SITE_URL } from '../src/lib/config.ts';
import { content } from '../src/lib/content.ts';

describe('blocks', () => {
  const NOW = new Date('2026-12-07T12:00:00Z');
  const all = blocks(content);
  const byId = blockIndex(content, NOW);

  // 44 ids approved 2026-12-07, 100 more with the project entries he approved on 2026-12-21, and the program-management
  // assistant's own bullet and this site's three, Carlson Funds' and his main languages (2026-12-28), and this
  // site's product strategy entry (2026-12-29).
  it('covers the 157 ids Razeen approved, each once, each with text', () => {
    expect(all).toHaveLength(157);
    expect(new Set(all.map((b) => b.id)).size).toBe(157);
    for (const b of all) expect(b.text.length).toBeGreaterThan(0);
  });

  it('links résumé bullets, education and skill groups to their place on the résumé', () => {
    expect(byId.get('sde2-meta-agent')?.url).toBe(`${SITE_URL}/resume/#sde2-meta-agent`);
    expect(byId.get('education-cs')?.text).toBe('University of Minnesota, Twin Cities (College of Science and Engineering), B.S., Computer Science, Summa Cum Laude');
    expect(byId.get('skills-cloud-devops')).toMatchObject({ url: `${SITE_URL}/resume/#skills-cloud-devops` });
    expect(byId.get('skills-cloud-devops')?.text).toMatch(/^Cloud\/DevOps: Docker, Git, AWS \(Lambda/);
  });

  it("links a project's points to its résumé line, until a write-up exists", () => {
    for (const id of ['stress-testing-context', 'stress-testing-cascade', 'stress-testing-follow-up']) {
      expect(byId.get(id)?.url).toBe(`${SITE_URL}/resume/#sde2-stress-testing`);
    }
  });

  it('gives each line the heading it sits under, so an internship bullet says it is early experience', () => {
    expect(byId.get('intern-aggregation-tool')?.section).toBe('SDE Intern, Amazon, Early experience (2020 – 2022)');
    expect(byId.get('sde2-meta-agent')?.section).toBe('Software Development Engineer II, Amazon');
    expect(byId.get('stress-testing-cascade')?.section).toBe('Automated stress testing for a business-critical payments platform; Software Development Engineer II, Amazon');
    expect(byId.get('skills-cloud-devops')?.section).toBe('Skills');
    expect(byId.get('education-cs')?.section).toBe('Education');
    expect(byId.get('headline')?.section).toBeUndefined();
    expect(byId.get('full-time-experience')?.section).toBeUndefined();
  });

  it('names the profile fields and leaves text no page shows without a link', () => {
    expect(byId.get('headline')?.url).toBe(`${SITE_URL}/#headline`);
    expect(byId.get('location')?.text).toBe(content.profile.open_to);
    expect(byId.get('contact')?.text).toContain(content.profile.contact.email);
    expect(byId.get('summary-amazon')?.url).toBeUndefined();
  });

  it('adds dates and durations as facts, under the chapter and role ids', () => {
    const facts = Object.fromEntries(factBlocks(content, NOW).map((b) => [b.id, b]));
    expect(facts['amazon-sde2']).toMatchObject({ text: 'Software Development Engineer II, Amazon, full-time, Apr 2026 – Present, 9 months', kind: 'fact' });
    expect(facts['amazon-payments'].text).toBe('Amazon payments, Jan 2024 – Present, 3 years');
    expect(facts['usbank'].text).toBe('Information Security Intern, U.S. Bancorp, internship, Early experience (2020 – 2022)');
    expect(facts['full-time-experience'].text).toBe(
      '3 years 5 months of full-time experience, Aug 2023 – Present, as of Dec 2026, not counting internships (Early experience, 2020 – 2022)',
    );
    expect(new Set(citable(content, NOW).map((b) => b.id)).size).toBe(citable(content, NOW).length);
  });

  it('makes skill group ids from the group names', () => {
    expect(skillGroupId('AI/ML')).toBe('skills-ai-ml');
    expect(skillGroupId('Frameworks/Tools')).toBe('skills-frameworks-tools');
  });
});
