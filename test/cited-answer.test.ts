// Cited answers: every quote is checked against the block it cites, and what fails never reaches a visitor.
import { describe, it, expect } from 'vitest';
import { blockIndex, citable } from '../src/lib/blocks.ts';
import { answerSchema, answerText, checkLead, citeAnswer, findQuote, FIRST_SHOWN, parts, unknownNames, type ModelAnswer, type Part } from '../src/lib/cited-answer.ts';
import { SITE_URL } from '../src/lib/config.ts';
import { askAbout, NOT_CHECKED_HEADING, notChecked, notOnSite, ROLE_QUESTION, SKILL_ONLY_NOTE } from '../src/lib/chat-config.ts';
import { content } from '../src/lib/content.ts';

const NOW = new Date('2026-12-07T12:00:00Z');
const block = (id: string) => blockIndex(content, NOW).get(id)!;
type Item = ModelAnswer['items'][number];
const item = (ask: string, match: Item['match'], evidence: [string, string][] = [], note = ''): Item => ({
  ask, match, note, evidence: evidence.map(([id, quote]) => ({ id, quote })),
});
const cite = (...items: Item[]) => citeAnswer(content, { on_topic: true, layout: 'fit', lead: '', items }, NOW);
const straight = (lead: string, question: string, ...items: Item[]) => citeAnswer(content, { on_topic: true, layout: 'answer', lead, items }, NOW, question);

describe('what he wants', () => {
  const headline = block('headline').text;
  const phrase = 'connect product strategy with technical execution';

  it('is never found as evidence for something the model found nothing for', () => {
    expect(headline).toContain(phrase); // or this tests nothing
    const { cited } = cite(item('technical execution', 'none'), item('AI-enabled products', 'none'));
    expect(cited.closest).toEqual([]);
    expect(cited.notMentioned).toEqual(['technical execution', 'AI-enabled products']);
  });
  it('gives way to work that shows it: product strategy cites this website, not the headline', () => {
    const [found] = cite(item('product strategy', 'none')).cited.closest;
    expect(found.quotes.length).toBeGreaterThan(0);
    for (const q of found.quotes) expect(q.id).toMatch(/^portfolio-site-strategy/);
  });
  it('is never a direct match for a role, but still answers what he is looking for', () => {
    const wants = item('technical execution', 'direct', [['headline', phrase]]);
    expect(cite(wants).cited).toMatchObject({ direct: [], closest: [], notMentioned: ['technical execution'] });
    expect(straight('', 'What role does he want?', { ...wants, ask: 'the role he wants' }).cited.direct[0].quotes[0].id).toBe('headline');
  });
});

describe("the role's main work", () => {
  const core_work = item('building AI agents', 'direct', [['sde2-meta-agent', block('sde2-meta-agent').text]]);
  const jdk = item('Java', 'direct', [['sde1-jdk17-migration', block('sde1-jdk17-migration').text]]);
  const ask = (layout: ModelAnswer['layout'], core: Item, ...items: Item[]) =>
    citeAnswer(content, { on_topic: true, layout, lead: '', core_work: core, items }, NOW).cited;

  it('comes first in a fit answer, once', () => {
    expect(ask('fit', core_work, jdk, { ...core_work, ask: 'Building AI agents' }).direct.map((i) => i.ask)).toEqual(['building AI agents', 'Java']);
  });
  it('is held to the same checks, so work the site does not show is not mentioned', () => {
    expect(ask('fit', item('building iOS apps', 'none'), jdk).notMentioned).toEqual(['building iOS apps']);
  });
  it('is left out when empty, and of any other answer', () => {
    expect(ask('fit', item('', 'none'), jdk).direct.map((i) => i.ask)).toEqual(['Java']);
    expect(ask('answer', core_work, jdk).direct.map((i) => i.ask)).toEqual(['Java']);
  });
  it('is required of the model', () => {
    expect((answerSchema(['x']) as { required: string[] }).required).toContain('core_work');
  });
});

describe('checking a quote', () => {
  it("accepts the block's words in order, and shows them as the site has them", () => {
    expect(findQuote(block('sde1-jdk17-migration'), 'drove zero-downtime JDK 17 migration')).toBe('Drove zero-downtime JDK 17 migration');
    expect(findQuote(block('sde1-jdk17-migration'), 'JDK 17 migration for $800B/year payments platform')).toBe('JDK 17 migration for $800B/year payments platform');
    expect(findQuote(block('sde1-runbooks'), 'cut oncall incident response time 50%')).toBe('Cut oncall incident response time 50%');
  });

  it("links a quote cited under the wrong id to the block that holds its words, and drops one no block holds", () => {
    const { cited, dropped } = cite(
      item('Internships', 'direct', [
        ['amazon-intern', 'Shipped extendible data aggregation tool to reduce incoming tickets by 12%'],
        ['full-time-experience', 'Internships at three companies before 2023'],
      ]),
    );
    expect(cited.direct[0].quotes).toEqual([
      { id: 'intern-aggregation-tool', text: 'Shipped extendible data aggregation tool to reduce incoming tickets by 12%', url: block('intern-aggregation-tool').url, section: block('intern-aggregation-tool').section },
    ]);
    expect(dropped).toBe(1);
  });

  it('shows a list entry whole, so a degree keeps its school and honors', () => {
    const cs = block('education-cs');
    expect(findQuote(cs, 'B.S., Computer Science')).toBe(cs.text);
    expect(cs.text).toContain('University of Minnesota');
    expect(findQuote(cs, 'B.S., Finance')).toBeUndefined();
  });

  it('rejects changed words, a paraphrase, part of a word, or a quote too short to mean anything', () => {
    expect(findQuote(block('sde1-jdk17-migration'), 'drove a zero-downtime JDK 17 migration')).toBeUndefined();
    expect(findQuote(block('sde2-architecture-decision'), 'worked with product teams on an architecture decision')).toBeUndefined();
    expect(findQuote(block('sde2-meta-agent'), 'tandardized how the team')).toBeUndefined();
    expect(findQuote(block('sde2-meta-agent'), 'meta-agent')).toBeUndefined();
  });

  it('accepts one entry from a list, and shows a date or duration whole', () => {
    expect(findQuote(block('skills-cloud-devops'), 'SQS')).toBe('SQS');
    expect(findQuote(block('contact'), 'hello@razeenahmad.com')).toBe('hello@razeenahmad.com');
    expect(findQuote(block('education-finance'), 'Summa Cum Laude')).toBe(block('education-finance').text);
    expect(findQuote(block('amazon-sde2'), '9 months')).toBe('Software Development Engineer II, Amazon, full-time, Apr 2026 – Present, 9 months');
    // The tool's note on what the total leaves out is in the fact's text, so quoting it shows the whole fact.
    expect(findQuote(block('full-time-experience'), 'Internships: Early experience, 2020 – 2022')).toBe(block('full-time-experience').text);
    // Words the fact doesn't hold fail like any quote, even though a fact is shown whole.
    expect(findQuote(block('full-time-experience'), '5 years of full-time experience')).toBeUndefined();
  });
});

describe('sorting an answer', () => {
  it('puts checked quotes under direct and closest, and keeps the note only on closest', () => {
    const { cited, dropped } = cite(
      item('Java', 'direct', [['sde1-jdk17-migration', 'Drove zero-downtime JDK 17 migration']], 'ignored'),
      item('Working with product teams', 'closest', [['sde2-architecture-decision', 'presenting each to senior engineers']], "Senior engineers, not product teams."),
    );
    expect(dropped).toBe(0);
    expect(cited.direct).toEqual([{ ask: 'Java', quotes: [{ id: 'sde1-jdk17-migration', text: 'Drove zero-downtime JDK 17 migration', url: `${SITE_URL}/resume/#sde1-jdk17-migration`, section: 'Software Development Engineer I, Amazon' }] }]);
    expect(cited.closest[0]).toMatchObject({ ask: 'Working with product teams', note: 'Senior engineers, not product teams.' });
  });

  it('drops a failed quote; with none left, searches the site, and says "not mentioned" only if that finds nothing', () => {
    const { cited, dropped } = cite(
      item('Product teams', 'direct', [['sde2-rules-engine', 'shipped features with product teams']]),
      item('Kafka', 'none'),
      item('Kotlin', 'direct', [['skills-languages', 'Kotlin']]),
    );
    expect(dropped).toBe(2);
    expect(cited.direct).toEqual([]);
    expect(cited.notMentioned).toEqual(['Product teams', 'Kafka', 'Kotlin']);
  });

  it('counts only exact words when it searches: "production" in the headline is not "product"', () => {
    expect(cite(item('Product teams', 'none')).cited.notMentioned).toEqual(['Product teams']);
  });

  it('looks for a one-word ask only in lists of names: "Next" (Next.js) is not "the next source"', () => {
    expect(citable(content, NOW).some((b) => b.kind === 'claim' && /\bnext\b/i.test(b.text))).toBe(true); // the line is there
    expect(cite(item('Next', 'none')).cited.notMentioned).toEqual(['Next']);
  });

  it("finds what the model missed: a skill it called not mentioned goes under closest, quoting the site's line", () => {
    const { cited } = cite(item('MongoDB', 'none'));
    expect(cited.notMentioned).toEqual([]);
    expect(cited.closest).toEqual([{ ask: 'MongoDB', note: SKILL_ONLY_NOTE, quotes: [{ id: 'skills-databases', text: block('skills-databases').text, url: block('skills-databases').url, section: 'Skills' }] }]);
  });

  it('finds it under another name the site uses for it: CI/CD is a deployment pipeline there', () => {
    const { cited } = cite(item('CI/CD', 'none'), item('Kafka', 'none'));
    expect(cited.closest[0].quotes.map((q) => q.id)).toContain('stress-testing-daily-run');
    expect(cited.notMentioned).toEqual(['Kafka']);
  });

  it("never says no write-up shows a skill that one does: SQS is in his AWS monitoring", () => {
    expect(cite(item('SQS', 'none')).cited.closest[0].note).toBeUndefined();
    expect(cite(item('TypeScript', 'direct', [['skills-languages', 'TypeScript']])).cited.closest[0].note).toBeUndefined();
  });

  it('takes out of a note what it wrongly calls missing, and keeps what the site really lacks', () => {
    const evidence: [string, string][] = [['stress-testing-daily-run', 'The stress test runs in the deployment pipeline once a day']];
    const note = (n: string) => cite(item('Developer platform', 'closest', evidence, n));
    expect(note("This is a daily stress test; the site doesn't show code reviews specifically.").cited.closest[0].note).toBe('This is a daily stress test.');
    expect(note("This is a daily stress test. The site doesn't show Kafka, CI/CD systems or Terraform.").cited.closest[0].note).toBe("This is a daily stress test. The site doesn't show Kafka or Terraform.");
    expect(note("The site's text doesn't describe the TypeScript work.").cited.closest[0].note).toBeUndefined();
    expect(note('TypeScript and React appear only on his skills list.').cited.closest[0].note).toBe('React appears only on his skills list.');
    expect(note("The site doesn't show Kafka or code reviews.").gaps).toEqual({ absent: ['Kafka'], listed: [], onRecord: ['code reviews'] });
  });

  it('leaves the rest of a note word for word', () => {
    const evidence: [string, string][] = [['stress-testing-daily-run', 'The stress test runs in the deployment pipeline once a day']];
    for (const n of ["This is a daily stress test, not a review process.", "It does not show C or C++ work, and his skills list names Java, Python and TypeScript.",
      "The site doesn't show APIs or SDKs for outside developers.", "The site doesn't show him building public APIs, MCP tools or integrations.", "The site doesn't show Kafka, and the comparison is left to the reader.", "It doesn't say whether he built the pipeline."]) {
      expect(cite(item('Streaming', 'closest', evidence, n)).cited.closest[0].note).toBe(n);
    }
  });

  it('counts the skills list alone as a closest match, never a direct one', () => {
    const { cited } = cite(
      item('MongoDB', 'direct', [['skills-databases', 'MongoDB']]),
      item('Python', 'direct', [['skills-languages', 'Python'], ['att-ml-pipeline', 'deploying an ML pipeline (Python, PySpark']]),
    );
    expect(cited.closest).toEqual([{ ask: 'MongoDB', note: SKILL_ONLY_NOTE, quotes: [{ id: 'skills-databases', text: 'MongoDB', url: `${SITE_URL}/resume/#skills-databases`, section: 'Skills' }] }]);
    expect(cited.direct).toEqual([{ ask: 'Python', quotes: [{ id: 'att-ml-pipeline', text: 'deploying an ML pipeline (Python, PySpark', url: `${SITE_URL}/resume/#att-ml-pipeline`, section: 'TDP Software Engineer, AT&T' }] }]);
  });

  it('keeps the first two quotes for each thing asked about', () => {
    const { cited } = cite(
      item('Load testing', 'direct', [
        ['sde2-stress-testing', 'building its first automated stress tests'],
        ['stress-testing-platform-choice', 'Scored three load-testing platforms'],
        ['stress-testing-daily-run', 'The stress test runs in the deployment pipeline once a day'],
      ]),
    );
    expect(cited.direct[0].quotes.map((q) => q.id)).toEqual(['sde2-stress-testing', 'stress-testing-platform-choice']);
  });

  it('strips markdown from what the model writes, and repeats no quote', () => {
    const { cited } = cite(item('**Java**', 'direct', [['sde1-jdk17-migration', 'Drove zero-downtime JDK 17 migration'], ['sde1-jdk17-migration', 'drove zero-downtime JDK 17 migration']]));
    expect(cited.direct[0].ask).toBe('Java');
    expect(cited.direct[0].quotes).toHaveLength(1);
  });

  it('writes the answer as plain text in the order the visitor sees it', () => {
    const { cited } = cite(
      item('Java', 'direct', [['sde1-jdk17-migration', 'Drove zero-downtime JDK 17 migration']]),
      item('Product teams', 'closest', [['sde2-architecture-decision', 'presenting each to senior engineers']], 'Engineers, not product teams.'),
      item('Kafka', 'none'),
    );
    expect(answerText(cited)).toBe(
      [
        'Direct match',
        'Java\n- “Drove zero-downtime JDK 17 migration” (Software Development Engineer I, Amazon)',
        'Closest match',
        'Product teams: Engineers, not product teams.\n- “presenting each to senior engineers” (Software Development Engineer II, Amazon)',
        'Not mentioned on the site\n- Kafka',
      ].join('\n\n'),
    );
  });
});

describe('the first view', () => {
  const quoted: [string, string][] = [['sde1-runbooks', 'Cut oncall incident response time 50%']];
  const some = (match: 'direct' | 'closest', n: number) => Array.from({ length: n }, (_, i) => item(`${match} ${i + 1}`, match, quoted, match === 'closest' ? `Note ${i + 1}.` : ''));
  const labels = (all: Part[]) => all.flatMap((p) => (p.kind === 'item' ? [p.label] : []));
  const buttons = (all: Part[]) => all.flatMap((p) => (p.kind === 'more' ? [p] : []));

  it('shows the first few of each group, then one button for the rest of that group, and always what the site leaves out', () => {
    const all = parts(cite(...some('direct', 6), ...some('closest', 12), item('Kafka', 'none')).cited);
    expect(all.map((p) => p.kind)).toEqual(['text', 'item', 'item', 'item', 'more', 'text', 'item', 'item', 'item', 'more', 'list']);
    expect(labels(all)).toEqual(['direct 1', 'direct 2', 'direct 3', 'closest 1', 'closest 2', 'closest 3']);
    expect(buttons(all).map((b) => [b.match, b.count])).toEqual([['direct', 3], ['closest', 9]]);
    expect(labels(buttons(all)[0].rest)).toEqual(['direct 4', 'direct 5', 'direct 6']);
    expect(labels(buttons(all)[1].rest)).toHaveLength(9);
    expect(all.at(-1)).toMatchObject({ kind: 'list', items: ['Kafka'] });
  });

  it('has no button when nothing is left, or only one match', () => {
    for (const n of [1, FIRST_SHOWN, FIRST_SHOWN + 1]) {
      const all = parts(cite(...some('direct', n)).cited);
      expect(labels(all)).toHaveLength(n);
      expect(buttons(all)).toEqual([]);
    }
    expect(buttons(parts(cite(...some('direct', FIRST_SHOWN + 2)).cited))).toMatchObject([{ count: 2 }]);
  });

  it('writes everything, quotes included, for the history and the eval', () => {
    const text = answerText(cite(...some('direct', 6), ...some('closest', 6)).cited);
    expect(text).toContain('direct 6\n- “Cut oncall incident response time 50%” (Software Development Engineer I, Amazon)');
    expect(text).toContain('closest 6: Note 6.\n- “Cut oncall incident response time 50%” (Software Development Engineer I, Amazon)');
    expect(text).not.toMatch(/show \d+ more/i);
  });
});

describe('the first view while more is being written', () => {
  const some = (n: number) => cite(...Array.from({ length: n }, (_, i) => item(`Java ${i}`, 'direct', [['sde1-jdk17-migration', 'Drove zero-downtime JDK 17 migration']]))).cited;
  const view = (n: number) => parts(some(n), true).map((p) => (p.kind === 'more' ? `more ${p.count}` : p.kind));
  it('never shows a match it would take back, and keeps the place of the button', () => {
    expect(view(2)).toEqual(['text', 'item', 'item']);
    expect(view(3)).toEqual(['text', 'item', 'item', 'item', 'more 0']);
    expect(view(4)).toEqual(['text', 'item', 'item', 'item', 'more 1']);
    expect(parts(some(4)).map((p) => p.kind)).toEqual(['text', 'item', 'item', 'item', 'item']); // whole: a single one left just shows
  });
});

describe('a straight answer (the answer layout)', () => {
  const PYTHON = item('Python', 'direct', [['att-ml-pipeline', 'deploying an ML pipeline (Python, PySpark']]);

  it('ends by asking what role they hire for when the answer depends on the role, and only then', () => {
    const best = (layout: 'fit' | 'answer', depends_on_role: boolean, ...items: Item[]) =>
      citeAnswer(content, { on_topic: true, layout, lead: 'It depends on the role.', depends_on_role, items }, NOW, 'His best work?').cited;
    const ai = item('For an AI role', 'direct', [['sde2-meta-agent', 'creating an agent that builds agents']]);
    expect(answerText(best('answer', true, ai))).toBe(
      ['It depends on the role.', 'For an AI role\n- “creating an agent that builds agents” (Software Development Engineer II, Amazon)', ROLE_QUESTION].join('\n\n'),
    );
    expect(answerText(best('answer', false, ai))).not.toContain(ROLE_QUESTION);
    expect(answerText(best('fit', true, ai))).not.toContain(ROLE_QUESTION);
    expect(answerText(best('answer', true, item('Kafka', 'none')))).not.toContain(ROLE_QUESTION); // nothing found
  });

  it('opens with the lead, then his lines with no heading or label, when one thing was asked and found', () => {
    const { cited, leadDropped } = straight('Yes, he has used Python.', 'Has he used Python?', PYTHON);
    expect(leadDropped).toBe(false);
    expect(answerText(cited)).toBe('Yes, he has used Python.\n\n- “deploying an ML pipeline (Python, PySpark” (TDP Software Engineer, AT&T)');
  });

  it('labels each thing when several were asked, and points to his email for what the site does not cover', () => {
    const { cited } = straight('He has used Python; the site does not say whether he needs a visa.', 'Python? Visa?', PYTHON, item('Visa sponsorship', 'none'));
    expect(answerText(cited)).toBe(
      [
        'He has used Python; the site does not say whether he needs a visa.',
        'Python\n- “deploying an ML pipeline (Python, PySpark” (TDP Software Engineer, AT&T)',
        notOnSite('Visa sponsorship'),
      ].join('\n\n'),
    );
  });

  it('leaves the lead out when nothing was found: the line pointing to his email says it all', () => {
    const { cited, leadDropped } = straight("The site doesn't say.", 'Visa? Pay?', item('visa sponsorship', 'none'), item('pay', 'none'));
    expect(leadDropped).toBe(false);
    expect(answerText(cited)).toBe("There doesn't seem to be anything on the website about visa sponsorship or pay. You can always reach Razeen at hello@razeenahmad.com.");
  });

  it('when the limits cut it short, says what it did not get to and gives a button that asks about each', () => {
    const one = { ...straight('', 'Kafka?', item('Kafka', 'none')).cited, cutShort: true };
    expect(answerText(one)).toBe(notChecked(['Kafka']));
    expect(parts(one)).toEqual([{ kind: 'text', role: 'ask-him', text: notChecked(['Kafka']), asks: [{ label: 'Kafka', question: askAbout('Kafka') }] }]);
    expect(notChecked(['Kafka', 'Go', 'Spark'])).toContain('before Kafka, Go and Spark.');
    const posting = { ...citeAnswer(content, { on_topic: true, layout: 'fit', lead: '', items: [item('Kafka', 'none'), item('Go', 'none')] }, NOW, 'posting').cited, cutShort: true };
    expect(parts(posting)).toEqual([
      { kind: 'list', heading: NOT_CHECKED_HEADING, items: ['Kafka', 'Go'], asks: [{ label: 'Kafka', question: askAbout('Kafka') }, { label: 'Go', question: askAbout('Go') }] },
    ]);
    expect(answerText(posting)).toBe(`${NOT_CHECKED_HEADING}\n- Kafka\n- Go`); // buttons are the page's only
    expect(parts(straight('', 'Visa?', item('Visa sponsorship', 'none')).cited)[0]).not.toHaveProperty('asks'); // not cut short: nothing to ask
  });

  it('drops a lead that rates him, or names a number or a technology that is in neither the quotes nor the question', () => {
    expect(straight('Yes, he is a strong Python engineer.', 'Python?', PYTHON)).toMatchObject({ leadDropped: true, cited: { lead: '' } });
    expect(straight('Yes, he used Python and Kafka.', 'Python?', PYTHON).leadDropped).toBe(true);
    expect(straight('Yes, he used Python for 5% of the pipeline.', 'Python?', PYTHON).leadDropped).toBe(true);
    expect(straight('Yes, he has used Python for 12 years.', 'Python?', PYTHON).leadDropped).toBe(true); // a bare count
    expect(straight('Yes, he has used Python, though not for 12 years.', 'Python for 12 years?', PYTHON).leadDropped).toBe(false);
    expect(straight('Not on the site, but he has used Python.', 'Does he know Kafka?', PYTHON).leadDropped).toBe(false);
  });

  it("lets the lead name the employer of a line it quotes, and no other", () => {
    expect(straight('Yes, he used Python at AT&T.', 'Python?', PYTHON).leadDropped).toBe(false);
    expect(straight('Yes, he used Python at Amazon.', 'Python?', PYTHON).leadDropped).toBe(true);
  });

  it("lets the lead name the skills a quoted line is tagged with, and their résumé group", () => {
    const agent = item('Agents', 'direct', [['sde2-meta-agent', 'creating an agent that builds agents']]);
    expect(straight('He has built LLM agents.', 'Agents?', agent).leadDropped).toBe(false);
    expect(straight('He has built AI agents.', 'Agents?', agent).leadDropped).toBe(false);
    const jdk = item('Java', 'direct', [['sde1-jdk17-migration', 'Drove zero-downtime JDK 17 migration']]);
    expect(straight('He has built AI agents.', 'Java?', jdk).leadDropped).toBe(true); // tagged Java only
  });

  it('ignores a lead on the fit layout, and reads the layout whatever its capitalization', () => {
    expect(citeAnswer(content, { on_topic: true, layout: 'fit', lead: 'Yes.', items: [PYTHON] }, NOW).cited.lead).toBe('');
    expect(citeAnswer(content, { on_topic: true, layout: 'ANSWER' as 'answer', lead: 'Yes.', items: [PYTHON] }, NOW).cited.layout).toBe('answer');
  });

  it('checks names only past the first word of a sentence, and lets his own name through', () => {
    expect(unknownNames('Kafka is not on the site. He used Spark at Google.', ['Spark'], ['razeen'])).toEqual(['Google']);
    expect(checkLead("Razeen's résumé lists Python.", ['Python'], ['razeen', 'ahmad'])).toBe("Razeen's résumé lists Python.");
  });

  it('checks only the capitalized parts of a hyphenated word', () => {
    expect(unknownNames('He has built LLM-based agents.', ['LLM APIs'])).toEqual([]);
    expect(unknownNames('He has built Kafka-based queues.', ['Spark'])).toEqual(['Kafka']);
  });
});

describe('follow-ups', () => {
  const java = item('Java', 'direct', [['sde1-jdk17-migration', 'Drove zero-downtime JDK 17 migration']]);
  const load = item('Load testing', 'direct', [['sde2-stress-testing', 'building its first automated stress tests']]);
  const oncall = item('On-call', 'direct', [['sde1-runbooks', 'Cut oncall incident response time 50%']]);
  const ecs = item('ECS', 'direct', [['stress-testing-cascade', 'failed health checks caused ECS to replace the task']]);
  const withFollowUps = (follow_ups: ModelAnswer['follow_ups'], question: string, ...items: Item[]) =>
    citeAnswer(content, { on_topic: true, layout: 'fit', lead: '', items, follow_ups }, NOW, question).cited;

  it('keeps the first three that pass, each tied to a match that has quotes, or to the whole answer', () => {
    const cited = withFollowUps(
      [
        { question: 'How did he keep the migration zero-downtime?', item: 'Java' },
        { question: 'What has he built with it?', item: 'Kafka' }, // the site doesn't cover it
        { question: 'What else has he run on-call?', item: 'on-call' }, // any capitalization
        { question: 'What did he lead?', item: 'Leadership' }, // nothing asked by that name
        { question: 'What is he working on now?', item: '' },
        { question: 'What did he learn from it?', item: '' }, // past the first three
      ],
      'Has he done migrations?',
      java, oncall, item('Kafka', 'none'),
    );
    expect(cited.followUps).toEqual([
      { question: 'How did he keep the migration zero-downtime?', item: 'Java' },
      { question: 'What else has he run on-call?', item: 'On-call' },
      { question: 'What is he working on now?' },
    ]);
  });

  it("holds each to the lead's rules, and drops one too long for a button, the visitor's own question or a repeat", () => {
    const cited = withFollowUps(
      [
        { question: 'Is he a strong engineer?', item: '' }, // rates him
        { question: 'Did the migration use Kubernetes?', item: 'Java' }, // a technology the quotes don't name
        { question: 'How did he plan and test and roll out and monitor the whole JDK migration?', item: '' }, // 15 words
        { question: 'Has he done migrations?', item: '' },
        { question: 'How long did the **migration** take?', item: '' },
        { question: 'How long did the migration take', item: '' },
      ],
      'Has he done migrations?',
      java,
    );
    expect(cited.followUps).toEqual([{ question: 'How long did the migration take?' }]);
  });

  it("shows a match's follow-ups right after it, behind the button when it is, and the rest last; plain text leaves them out", () => {
    const cited = withFollowUps(
      [
        { question: 'How did he test the migration?', item: 'Java' },
        { question: 'What did ECS replace?', item: 'ECS' },
        { question: 'What does he want to work on next?', item: '' },
      ],
      'Show me his backend work',
      java, load, oncall, ecs, item('Runbooks', 'direct', [['sde1-runbooks', 'Cut oncall incident response time 50%']]),
    );
    const shown = (all: Part[]): unknown[] => all.map((p) => (p.kind === 'follow-ups' ? p.questions : p.kind === 'more' ? { more: shown(p.rest) } : p.kind));
    expect(shown(parts(cited))).toEqual([
      'text', 'item', ['How did he test the migration?'], 'item', 'item',
      { more: ['item', ['What did ECS replace?'], 'item'] },
      ['What does he want to work on next?'],
    ]);
    expect(answerText(cited)).not.toMatch(/test the migration|ECS replace|work on next/);
  });

  it('marks how well each match fits a posting, and marks nothing in a plain answer', () => {
    const items = [java, item('RAG', 'closest', [['sde1-runbooks', 'Cut oncall incident response time 50%']], 'The nearest is his on-call work.')];
    const marks = (layout: 'fit' | 'answer') =>
      parts(citeAnswer(content, { on_topic: true, layout, lead: '', items }, NOW, 'posting').cited).flatMap((p) => (p.kind === 'item' ? [[p.match, p.marked]] : []));
    expect(marks('fit')).toEqual([['direct', true], ['closest', true]]);
    expect(marks('answer')).toEqual([['direct', false], ['closest', false]]);
  });

  it('still shows one tied to the whole answer when nothing asked was found, holding it to the question alone', () => {
    const cited = citeAnswer(content, {
      on_topic: true, layout: 'answer', lead: '', items: [item('Kafka', 'none')],
      follow_ups: [{ question: 'What has he built with Java?', item: '' }, { question: 'What does he work on day to day?', item: '' }],
    }, NOW, 'Has he used Kafka?').cited;
    expect(parts(cited).map((p) => (p.kind === 'follow-ups' ? p.questions : p.kind))).toEqual(['text', ['What does he work on day to day?']]);
  });
});

describe('the format the API enforces', () => {
  it('lets the model cite only ids that exist', () => {
    const ids = citable(content, NOW).map((b) => b.id);
    const schema = answerSchema(ids) as any;
    expect(schema.properties.items.items.properties.evidence.items.properties.id.enum).toEqual(ids);
    expect(schema.required).toEqual(['on_topic', 'layout', 'lead', 'depends_on_role', 'core_work', 'items', 'follow_ups']);
    expect(JSON.stringify(schema)).not.toMatch(/minLength|maxLength|minimum|oneOf/); // unsupported by structured outputs
  });
});

describe('a posting\'s priorities', () => {
  it('puts required items before preferred ones in the fit layout, keeping the model\'s order within each', async () => {
    const { finishAnswer } = await import('../src/lib/cited-answer.ts');
    const { content } = await import('../src/lib/content.ts');
    const now = new Date('2026-12-21T12:00:00Z');
    const item = (ask: string, priority: 'required' | 'preferred') => ({ ask, match: 'none' as const, priority, note: '', evidence: [] });
    const a = { on_topic: true, layout: 'fit' as const, lead: '', items: [item('LLMs', 'preferred'), item('Go', 'required'), item('RAG', 'preferred'), item('Rust', 'required')] };
    expect(finishAnswer(content, a, now).cited?.notMentioned).toEqual(['Go', 'Rust', 'LLMs', 'RAG']);
    expect(finishAnswer(content, { ...a, layout: 'answer' as const }, now).cited?.notMentioned).toEqual(['LLMs', 'Go', 'RAG', 'Rust']);
  });
});

describe('a none item\'s note', () => {
  it('is never shown: it is the model\'s reasoning about the nearest fact, not something the site says', async () => {
    const { finishAnswer, answerText } = await import('../src/lib/cited-answer.ts');
    const now = new Date('2026-12-21T12:00:00Z');
    const secret = 'Nearest is the latency work, which is not the same kind of work';
    const a = { on_topic: true, layout: 'fit' as const, lead: '', items: [{ ask: 'Kafka', match: 'none' as const, note: secret, evidence: [] }] };
    const done = finishAnswer(content, a, now);
    expect(JSON.stringify(done)).not.toContain(secret);
    expect(answerText(done.cited!)).not.toContain(secret);
  });
});
