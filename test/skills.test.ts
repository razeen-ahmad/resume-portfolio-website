import { describe, it, expect } from 'vitest';
import { content } from '../src/lib/content.ts';
import { findSkill, listedSkills, skillsWithEvidence } from '../src/lib/skills.ts';

const listed = listedSkills(content);
const used = Object.fromEntries(skillsWithEvidence(content).map((s) => [s.skill, s.used_in]));

describe('the skills list', () => {
  it('splits "AWS (Lambda, ECS, …)" into skills under AWS', () => {
    const aws = listed.filter((s) => s.part_of === 'AWS').map((s) => s.skill);
    expect(aws).toEqual(['Lambda', 'ECS', 'S3', 'SQS', 'SNS', 'CloudWatch', 'CloudTrail']);
  });
  it('keeps one name in brackets or a slash as another name for the same skill', () => {
    expect(findSkill(listed, 'SQL')?.skill).toBe('Relational (SQL)');
    expect(findSkill(listed, 'opensearch')?.skill).toBe('Elasticsearch/OpenSearch');
    expect(findSkill(listed, 'AWS')).toBeUndefined(); // too broad: a tag names the service
  });
});

describe('where each skill is used', () => {
  it('collects the bullets that name it, each with its id and a link to the bullet on the résumé', () => {
    expect(used['Python'].map((e) => e.role)).toEqual(['TDP Software Engineer, AT&T', 'Equity Research Analyst, Carlson Funds']);
    expect(used['Python'].map((e) => (e.kind === 'highlight' ? [e.id, e.url] : []))).toEqual([
      ['att-ml-pipeline', 'https://razeenahmad.com/resume/#att-ml-pipeline'],
      ['carlson-trading-strategies', 'https://razeenahmad.com/resume/#carlson-trading-strategies'],
    ]);
    expect(used['Java'][0]).toMatchObject({ kind: 'highlight', role: 'Software Development Engineer I, Amazon' });
  });
  it('collects projects through their skills', () => {
    expect(used['ECS']).toEqual([
      { kind: 'project', role: 'Software Development Engineer II, Amazon', id: 'stress-testing', title: expect.any(String) },
    ]);
    expect(used['DynamoDB'][0]).toMatchObject({ kind: 'project', id: 'stress-testing' });
  });
  it('leaves a skill nothing shows with an empty list', () => {
    expect(used['TypeScript']).toEqual([]);
    expect(used['Lambda']).toEqual([]);
  });
});

describe('citing the skills list', () => {
  it("gives each skill its group's block id", () => {
    const sqs = skillsWithEvidence(content).find((s) => s.skill === 'SQS');
    expect(sqs?.group_id).toBe('skills-cloud-devops');
  });
});
