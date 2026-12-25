// Words a job posting uses for something the site says differently ("CI/CD" for a "deployment pipeline"), so a search
// finds it and an answer doesn't call it missing (on-record.ts). One entry covers every write-up, present and future,
// where a tag would go on each (Razeen's pick, 2026-12-24). Claude drafts entries and Razeen approves them.
// An entry must be exact, because a loose one hides a real gap: with "Kubernetes" beside "ECS", an answer would never
// say the site doesn't show Kubernetes. Similar work is what a closest match is for.
import { words } from './search.ts';

export interface Terms {
  /** Names for one thing: asking for any of them finds all of them. */
  same: string[];
  /** Kinds or examples of it: DynamoDB shows NoSQL. One way only: asking for DynamoDB doesn't find NoSQL. */
  kinds?: string[];
}

export const TERMS: Terms[] = [
  // Building and releasing
  { same: ['CI/CD', 'continuous delivery', 'continuous deployment', 'deployment pipeline', 'release pipeline'] },
  { same: ['feature flags', 'feature toggles', 'feature gates'] },
  { same: ['staged rollout', 'phased rollout', 'gradual rollout', 'progressive rollout', 'rolled out in stages'] },
  { same: ['zero downtime', 'no downtime', 'without downtime'] },
  { same: ['infrastructure as code', 'IaC'], kinds: ['CDK', 'CloudFormation', 'Terraform'] },
  { same: ['code review', 'peer review', 'pull request review', 'PR review'] },
  { same: ['design review', 'architecture review'] },
  { same: ['design document', 'design doc', 'technical design document'] },
  { same: ['load testing', 'stress testing'] },
  { same: ['performance testing'], kinds: ['load testing', 'stress testing'] },
  // Running it
  { same: ['on-call', 'oncall', 'on-call rotation', 'pager duty'] },
  { same: ['postmortem', 'post-mortem', 'incident review'] },
  { same: ['incident response', 'incident management'] },
  { same: ['root cause analysis', 'root cause', 'RCA'], kinds: ['traced it to'] },
  { same: ['rate limiting', 'throttling'] },
  { same: ['cascading failure', 'cascading overload failure'] },
  { same: ['garbage collection', 'GC'] },
  { same: ['Java 17', 'JDK 17'] },
  // Cloud and data
  { same: ['AWS', 'Amazon Web Services'] },
  { same: ['cloud infrastructure', 'cloud platform', 'cloud services', 'public cloud'], kinds: ['AWS', 'GCP', 'Azure'] },
  { same: ['containers', 'containerization'], kinds: ['Docker', 'ECS', 'Kubernetes'] },
  { same: ['container orchestration'], kinds: ['ECS', 'Kubernetes'] },
  { same: ['serverless'], kinds: ['Lambda'] },
  { same: ['message queue', 'message broker'], kinds: ['SQS', 'RabbitMQ'] },
  { same: ['event-driven architecture', 'event-driven systems', 'event-driven'], kinds: ['EventBridge'] },
  { same: ['NoSQL', 'non-relational database'], kinds: ['DynamoDB', 'MongoDB'] },
  { same: ['relational database', 'SQL database', 'SQL'], kinds: ['PostgreSQL', 'Postgres', 'MySQL'] },
  { same: ['PostgreSQL', 'Postgres'] },
  { same: ['Spark', 'Apache Spark'], kinds: ['PySpark'] },
  // AI
  { same: ['LLM', 'large language model'] },
  { same: ['generative AI', 'GenAI', 'gen AI'] },
  { same: ['AI agent', 'agentic AI', 'agentic systems', 'agentic workflow', 'LLM agent', 'autonomous agent'] },
  { same: ['multi-agent', 'multi-agent systems', 'multi-agent orchestration', 'agent orchestration'] },
  { same: ['tool calling', 'function calling', 'tool use', 'calls tools'] },
  { same: ['MCP', 'Model Context Protocol'] },
  { same: ['machine learning', 'ML'], kinds: ['predictive modeling', 'Random Forest', 'Neural Networks'] },
  { same: ['AI coding tools', 'AI coding assistants', 'AI-assisted development'], kinds: ['Claude Code', 'Codex', 'Kiro', 'Cursor'] },
  // Security
  { same: ['least privilege', 'least-privilege access'] },
  { same: ['identity and access management', 'IAM'] },
  // Judgment calls: his work shows each, though no line says so. Razeen said yes to all four, 2026-12-24.
  { same: ['developer tools'], kinds: ['agent builder'] },
  { same: ['distributed systems'], kinds: ['downstream dependencies'] },
  { same: ['fintech', 'financial technology'], kinds: ['payments platform'] },
  { same: ['data platform'], kinds: ['Palantir Foundry'] },
];

const key = (s: string) => words(s).join(' ');

/**
 * The other ways to say a term: its entry's names and kinds, without the term itself; none for a term on no entry.
 * Exact but for word forms ("feature flag" finds "feature flags"), so part of a longer phrase doesn't count.
 */
export function otherWays(term: string, terms: Terms[] = TERMS): string[] {
  return ways(terms, (name) => name === key(term), [key(term)]);
}

/**
 * For search: the other ways to say every listed term a longer text holds, such as a posting's requirement. A term
 * `found` as it is needs none (its stems, as `words` gives them, joined by spaces): they would only crowd its matches.
 */
export function otherWaysIn(text: string, found: (name: string) => boolean, terms: Terms[] = TERMS): string[] {
  const k = ` ${key(text)} `;
  return ways(terms, (name) => k.includes(` ${name} `) && !found(name), []);
}

function ways(terms: Terms[], asked: (name: string) => boolean, known: string[]): string[] {
  const seen = new Set(known);
  const out: string[] = [];
  for (const t of terms) {
    const names = t.same.map(key);
    if (!names.some(asked)) continue;
    for (const n of names) if (asked(n)) seen.add(n);
    for (const w of [...t.same, ...(t.kinds ?? [])]) {
      if (seen.has(key(w))) continue;
      seen.add(key(w));
      out.push(w);
    }
  }
  return out;
}
