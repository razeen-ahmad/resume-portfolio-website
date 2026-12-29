// The search behind match_requirements (src/lib/evidence.ts): every citable fact, by its words and tags, BM25-ranked,
// each requirement searched in its phrasings and the rankings fused.
import { describe, it, expect } from 'vitest';
import { bm25, buildIndex, FACTS_PER_REQUIREMENT, MAX_FACTS_PER_REQUIREMENT, matchRequirements, partsOf } from '../src/lib/evidence.ts';
import { citable } from '../src/lib/blocks.ts';
import { content } from '../src/lib/content.ts';

const NOW = new Date('2026-12-21T12:00:00Z');
const index = buildIndex(content, NOW);
const top = (ask: string, also: string[] = []) => matchRequirements(index, [{ ask, also }])[0].facts.map((f) => f.id);

describe('evidence search', () => {
  it('never offers what he wants as evidence of what he has done', () => {
    for (const ask of ['product strategy', 'product engineering', 'accountability']) {
      expect(top(ask)).not.toContain('headline');
      expect(top(ask)).not.toContain('looking-for');
    }
  });
  it('indexes every citable fact but his life outside work, his contact line and what he wants, each with where it is', () => {
    const ids = new Set(index.facts.map((f) => f.id));
    expect(ids.size).toBe(citable(content, NOW).length - 4);
    expect(ids.has('outside-work')).toBe(false);
    expect(index.facts.find((f) => f.id === 'rules-platform-decision-ai-first')!.where).toBe('project rules-platform-decision, role amazon-sde2');
    expect(index.facts.find((f) => f.id === 'skills-databases')!.where).toBe('skills list');
    expect(index.facts.find((f) => f.id === 'education-cs')!.where).toBe('education');
  });
  it('weighs a rare word over a common one: "Kiro" alone finds the AI-first design work near the top', () => {
    expect(bm25(index, 'Kiro').slice(0, 3).map((x) => x.fact.id)).toContain('rules-platform-decision-ai-first');
    const ai = index.idf.get('ai')!, kiro = index.idf.get('kiro')!;
    expect(kiro).toBeGreaterThan(ai);
  });
  it("matches a fact by its tags, the skills its bullet or project shows, when its text doesn't use the words", () => {
    // The point says "AI-first ... Kiro and Amazon Q CLI"; its project is tagged "AI-assisted development".
    expect(top('AI-assisted development')).toContain('rules-platform-decision-ai-first');
  });
  it('finds what one phrasing misses through another, and gives at most a few facts a requirement', () => {
    expect(top('big data')).not.toContain('att-ml-pipeline');
    expect(top('big data', ['Spark data pipelines', 'PySpark'])).toContain('att-ml-pipeline');
    expect(top('agents', ['AI agents', 'LLM', 'multi-agent']).length).toBe(FACTS_PER_REQUIREMENT);
  });
  it('finds a term by its other names, when the record says it another way (same-terms.ts)', () => {
    expect(top('CI/CD')).toContain('stress-testing-daily-run');
    expect(top('Container orchestration, networking, load balancing, CI/CD')).toContain('jdk17-migration-single-deployment');
  });
  it('returns nothing for a requirement no fact or tag touches', () => {
    expect(top('Kafka streams')).toEqual([]);
  });
});

describe('a requirement that names several things', () => {
  it('is searched part by part, so one part can\'t crowd out another', () => {
    expect(partsOf('Cloud infrastructure, data platforms, APIs, production observability')).toEqual(['Cloud infrastructure', 'data platforms', 'APIs', 'production observability']);
    expect(partsOf('AI-assisted development')).toEqual([]);
    // Searched whole, cloud and monitoring took every slot (eval, 2026-12-22); the rewording "PySpark Foundry" finds the AT&T pipeline.
    expect(top('Cloud infrastructure, data platforms, APIs, production observability', ['AWS', 'CloudWatch', 'CloudTrail', 'monitoring', 'PySpark Foundry'])).toContain('att-ml-pipeline');
  });
  it('gets room for every phrasing\'s best match, up to the most', () => {
    const many = top('Java, Python, TypeScript, AWS, SQL, React, Docker, Git, ECS, Lambda, S3, Spring Boot', ['backend', 'cloud']);
    expect(many.length).toBe(MAX_FACTS_PER_REQUIREMENT);
  });
});
