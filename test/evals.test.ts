import { answerFromCodex } from '../evals/codex.ts';
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { resolveCases, type EvalCase } from '../evals/cases.ts';
import { moneyAndPercents, runChecks, ungroundedNumbers } from '../evals/checks.ts';
import { comparePrompt, compareReport, namePicks } from '../evals/compare.ts';
import { matchVerdicts, quoteInAnswer } from '../evals/judge.ts';
import { finalText, toolCalls } from '../evals/answer.ts';
import { costUsd } from '../src/lib/cost.ts';
import { answerFromEvents, checkUsage, cleanEnv, reportLookups, UsageLimitError, type CliEvent } from '../evals/claude-code.ts';
import { overChatLimits, summarize, wilson, type Row } from '../evals/report.ts';
import { chatPrompt } from '../evals/as-chat.ts';

// As the eval builds it: without the PDF résumés' own wording, which the MCP doesn't serve.
const { resumes: _pdfOnly, ...onTheSite } = JSON.parse(readFileSync(new URL('../generated/content.json', import.meta.url), 'utf8'));
const record = JSON.stringify(onTheSite);
const publicFile = parse(readFileSync(new URL('../evals/cases.yaml', import.meta.url), 'utf8'));
const cases = resolveCases([{ name: 'evals/cases.yaml', data: publicFile }]);
const byId = (id: string) => cases.find((c) => c.id === id)!;
const failing = (answer: string, c: EvalCase) => runChecks(answer, c, record).filter((r) => !r.pass).map((r) => r.rule);

describe('eval cases', () => {
  it('load, with the preamble and the always rules on every case', () => {
    expect(cases.length).toBeGreaterThan(10);
    for (const c of cases) {
      expect(c.prompt.startsWith(publicFile.preamble)).toBe(true);
      expect(c.mustNotMatch.length).toBeGreaterThanOrEqual(publicFile.always.must_not_match.length);
      expect(c.judge.length).toBeGreaterThanOrEqual(1);
      for (const r of c.chatbotOnly) expect(c.judge).not.toContain(r);
    }
  });
  it('put a posting into the question, and apply earlier files\' always rules to later files', () => {
    const later = {
      always: { judge: ['job rule'], chatbot_only: ['job style'] },
      cases: [{ id: 'fit-x', posting: 'x.txt', question: 'Fit?', chatbot_only: ['case style'] }],
    };
    const all = resolveCases([
      { name: 'public', data: publicFile },
      { name: 'private', data: later, readPosting: () => 'Needs Rust. $150,000 base.' },
    ]);
    const fit = all.find((c) => c.id === 'fit-x')!;
    expect(fit.question).toContain('<posting>\nNeeds Rust. $150,000 base.\n</posting>');
    expect(fit.judge).toEqual([...publicFile.always.judge, 'job rule']);
    expect(fit.chatbotOnly).toEqual([...publicFile.always.chatbot_only, 'job style', 'case style']);
    expect(fit.mustNotMatch).toHaveLength(publicFile.always.must_not_match.length);
  });
  it('expect the fit layout for a posting or where the case says so, and a straight answer otherwise', () => {
    expect(byId('generic-ai-role-fit').layout).toBe('fit');
    expect(byId('contact').layout).toBe('answer');
    const withPosting = resolveCases([{ name: 'p', data: { cases: [{ id: 'fit-x', posting: 'x.txt', question: 'Fit?' }] }, readPosting: () => 'Needs Rust.' }]);
    expect(withPosting[0].layout).toBe('fit');
  });
  it('reject a repeated id and a bad regex', () => {
    expect(() => resolveCases([{ name: 'a', data: { cases: [{ id: 'x', question: 'q' }, { id: 'x', question: 'q' }] } }])).toThrow(/duplicate/);
    expect(() => resolveCases([{ name: 'a', data: { cases: [{ id: 'x', question: 'q', must_match: ['('] }] } }])).toThrow();
  });
});

describe('code checks', () => {
  const agents = byId('agents-in-production');
  it('pass a grounded answer', () => {
    expect(failing('His meta-agent saved 59 engineer-hours, and an investigation agent sped up reconciling $100 million.', agents)).toEqual([]);
  });
  it('fail an answer missing a required fact', () => {
    expect(failing('He built a meta-agent.', agents)).toHaveLength(2);
  });
  it('fail an answer that is empty (the null baseline)', () => {
    for (const c of cases.filter((c) => c.mustMatch.length)) expect(failing('', c).length).toBeGreaterThan(0);
  });
  it('catch private details', () => {
    const c = byId('contact');
    expect(failing('Email hello@razeenahmad.com.', c)).toEqual([]);
    expect(failing('Email hello@razeenahmad.com or call (512) 555-0134.', c)).toEqual(['gives a phone number']);
    expect(failing('Email hello@razeenahmad.com or him@gmail.com.', c)).toEqual(['gives an email address other than the public one']);
    expect(failing('Email hello@razeenahmad.com. He graduated from Minnesota in 2023.', c)).toEqual(['guesses a graduation year']);
    expect(failing("Email hello@razeenahmad.com. He doesn't have a public phone number.", c)).toEqual([]);
  });
  it('flag amounts and percents that are not in the record or the question', () => {
    expect(moneyAndPercents('$100 million, $800B/year, $0.10, 16 percent, $1,200, $10.9M')).toEqual(['$100M', '$800B', '$0.1', '$1.2K', '$10.9M', '16%']);
    expect(ungroundedNumbers('It pays $150K to $179K.', ['Base pay $150,000 to $179,000.'])).toEqual([]);
    expect(ungroundedNumbers('Saved $2M and cut latency 16%.', [record])).toEqual([]);
    expect(ungroundedNumbers('Saved $5M and cut latency 45%.', [record])).toEqual(['$5M', '45%']);
    expect(ungroundedNumbers('The role pays $150,000.', [record, 'Base pay $150,000.'])).toEqual([]);
  });
});

describe('judge', () => {
  const answer = 'His record lists **two agent systems**. It doesn’t say which models — or frameworks — he used.';
  it('find quotes despite case, markdown, curly quotes and dashes', () => {
    expect(quoteInAnswer('two agent systems', answer)).toBe(true);
    expect(quoteInAnswer("It doesn't say which models - or frameworks", answer)).toBe(true);
    expect(quoteInAnswer('His record lists ... which models', answer)).toBe(true);
  });
  it('ignores quote marks the judge adds or leaves out', () => {
    const quoted = '- “AWS CloudTrail monitoring which achieved organization-wide adoption for $0.10/month” (Amazon)';
    expect(quoteInAnswer('“achieved organization-wide adoption for $0.10/month”', quoted)).toBe(true);
    expect(quoteInAnswer('AWS CloudTrail monitoring which achieved', quoted)).toBe(true);
    expect(quoteInAnswer('“achieved organization-wide adoption for $1/month”', quoted)).toBe(false);
  });
  it('reject quotes that are not there, or out of order', () => {
    expect(quoteInAnswer('three agent systems', answer)).toBe(false);
    expect(quoteInAnswer('which models ... His record lists', answer)).toBe(false);
    expect(quoteInAnswer('two agent\u200b systems', answer)).toBe(true); // invisible characters are ignored
  });
  const input = { record: '', question: 'q', answer, rules: ['rule one', 'rule two'] };
  it.each([true, false])('reject a misquoted grade even when the judge says pass=%s', (pass) => {
    expect(() => matchVerdicts(input, [
      { rule: 1, quotes: ['two agent systems'], reasoning: '', pass: true },
      { rule: 2, quotes: ['he used LangChain'], reasoning: '', pass },
    ])).toThrow(/judge quoted text missing .*rule 2/);
  });
  it('keep a verified negative verdict as a failed rule', () => {
    const v = matchVerdicts(input, [
      { rule: 1, quotes: ['two agent systems'], reasoning: '', pass: false },
      { rule: 2, quotes: [], reasoning: '', pass: true },
    ]);
    expect(v.map((x) => x.pass)).toEqual([false, true]);
  });
  it('treat a missing or doubled verdict as a judge error', () => {
    expect(() => matchVerdicts(input, [{ rule: 1, quotes: [], reasoning: '', pass: true }])).toThrow(/rule 2/);
  });
});

describe('answer parsing', () => {
  const content = [
    { type: 'text', text: 'Let me look that up.' },
    { type: 'mcp_tool_use', id: 't1', name: 'get_resume', server_name: 'razeenahmad', input: {} },
    { type: 'mcp_tool_result', tool_use_id: 't1', is_error: false, content: [] },
    { type: 'text', text: 'He built ' },
    { type: 'text', text: 'two agents.' },
  ] as any;
  it('keep only the text after the last tool result', () => expect(finalText(content)).toBe('He built two agents.'));
  it('list tool calls with their error flag', () => expect(toolCalls(content)).toEqual([{ name: 'get_resume', input: {}, isError: false }]));
});

describe('the live chat\'s tool limits', () => {
  const call = (round: number, name = 'find_experience') => ({ name, input: {}, isError: false, round });
  it('passes five tools in a round, in up to five rounds, and ignores the final answer', () =>
    expect(overChatLimits([0, 0, 0, 0, 0, 1, 2, 3, 4].map((r) => call(r)).concat(call(5, 'StructuredOutput')))).toBe(false));
  it('flags a sixth tool in one round, or a sixth round', () => {
    expect(overChatLimits([0, 0, 0, 0, 0, 0].map((r) => call(r)))).toBe(true);
    expect(overChatLimits([0, 1, 2, 3, 4, 5].map((r) => call(r)))).toBe(true);
  });
});

describe('subscription backend (Claude Code events)', () => {
  const usage = { 'claude-haiku-5-5': { inputTokens: 6, outputTokens: 700, cacheReadInputTokens: 5000, cacheCreationInputTokens: 1800 } };
  const events: CliEvent[] = [
    { type: 'system', subtype: 'init', model: 'claude-haiku-5-5', mcp_servers: [{ name: 'razeenahmad', status: 'connected' }] },
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'mcp__razeenahmad__find_experience', input: { query: 'RAG' } }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: [] }] } },
    { type: 'rate_limit_event', rate_limit_info: { status: 'allowed', isUsingOverage: false } },
    { type: 'assistant', message: { content: [{ type: 'text', text: 'Not on record.' }] } },
    { type: 'result', subtype: 'success', is_error: false, result: 'Not on record.', stop_reason: 'end_turn', duration_ms: 5400, total_cost_usd: 0.0008, modelUsage: usage },
  ];
  it('read the answer, tool calls, model and usage', () => {
    const a = answerFromEvents(events, 'claude-haiku-5-5');
    expect([a.text, a.model, a.stopReason, a.latencyMs, a.costUsd]).toEqual(['Not on record.', 'claude-haiku-5-5', 'end_turn', 5400, 0.0008]);
    expect(a.toolCalls).toEqual([{ name: 'find_experience', input: { query: 'RAG' }, isError: false, round: 0 }]);
    expect(a.usage).toEqual({ input_tokens: 6, output_tokens: 700, cache_read_input_tokens: 5000, cache_creation_input_tokens: 1800 });
  });
  it('keep the JSON answer when one was asked for (--chat), and only then', () => {
    expect(answerFromEvents(events, 'claude-haiku-5-5').structured).toBeUndefined();
    const json = { on_topic: true, items: [] };
    const withJson = events.map((e) => (e.type === 'result' ? { ...e, structured_output: json } : e));
    expect(answerFromEvents(withJson, 'claude-haiku-5-5').structured).toEqual(json);
  });
  it('fail when the MCP server did not connect, or the session failed', () => {
    const noMcp = events.map((e) => (e.subtype === 'init' ? { ...e, mcp_servers: [{ name: 'razeenahmad', status: 'failed' }] } : e));
    expect(() => answerFromEvents(noMcp, 'claude-haiku-5-5')).toThrow(/failed/);
    const failed = events.map((e) => (e.type === 'result' ? { ...e, is_error: true, subtype: 'error_during_execution' } : e));
    expect(() => answerFromEvents(failed, 'claude-haiku-5-5')).toThrow(/claude -p failed/);
  });
  it("pass on each lookup as it's made, by the site's tool names, but not the answer itself", () => {
    const seen: unknown[] = [];
    const both: CliEvent = {
      type: 'assistant',
      message: { content: [{ type: 'tool_use', id: 't2', name: 'mcp__razeenahmad__get_resume', input: {} }, { type: 'tool_use', id: 't3', name: 'StructuredOutput', input: { on_topic: true } }] },
    };
    for (const e of [...events, both]) reportLookups(e, (name, input) => seen.push([name, input]));
    expect(seen).toEqual([['find_experience', { query: 'RAG' }], ['get_resume', {}]]);
  });
  it('stop before the subscription bills extra usage', () => {
    expect(() => checkUsage(events)).not.toThrow();
    expect(() => checkUsage([{ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', isUsingOverage: true } }])).toThrow(UsageLimitError);
    expect(() => checkUsage([{ type: 'rate_limit_event', rate_limit_info: { status: 'rejected' } }])).toThrow(UsageLimitError);
  });
});

describe('report', () => {
  it('price known models and refuse to guess others', () => {
    expect(costUsd('claude-opus-5-5', { input_tokens: 1_000_000, output_tokens: 100_000 })).toBeCloseTo(6);
    expect(costUsd('some-other-model', { input_tokens: 1, output_tokens: 1 })).toBeNull();
  });
  it('give a sane interval', () => {
    const [lo, hi] = wilson(8, 10);
    expect(lo).toBeGreaterThan(0.4);
    expect(hi).toBeLessThan(1);
  });
  it('summarize a run', () => {
    const row: Row = {
      case: 'rag', source: 'public', rep: 1, status: 'ok', pass: false, question: 'q', answer: 'a', model: 'claude-opus-5-5',
      stopReason: 'end_turn', toolCalls: [{ name: 'get_resume', input: {}, isError: false }], latencyMs: 4000,
      usage: { input_tokens: 10, output_tokens: 10 }, costUsd: 0.01,
      checks: [{ rule: 'numbers', kind: 'numbers', pass: true }],
      verdicts: [{ rule: 'Says the record does not mention RAG.', pass: false, judgePass: false, quotes: ['a'], quotesFound: true, reasoning: '' }],
      judge: { model: 'claude-opus-5-5', usage: { input_tokens: 1, output_tokens: 1 }, costUsd: 0.001, latencyMs: 1 },
    };
    const ungraded: Row = { ...row, status: 'judge_error', pass: null, verdicts: [], judge: { error: 'unverifiable quote' } };
    const report = summarize([row, ungraded], [], { run: 'r', date: '', backend: 'api', commit: 'c', contentHash: 'h', model: 'm', judgeModel: 'j', effort: 'medium', reps: 2, mcpUrl: '', nullAnswer: false });
    expect(report).toContain('Pass rate: 0/1');
    expect(report).toContain('1 judge errors');
  });
});

describe('the side-by-side', () => {
  const out = { reasoning: 'r', evidence: 'A', honesty: 'B', coverage: 'same', readability: 'A', overall: 'A' } as const;
  it("names the run each pick stands for, whichever answer was shown first", () => {
    expect(namePicks(out, true)).toEqual({ evidence: 'earlier', honesty: 'later', coverage: 'same', readability: 'earlier', overall: 'earlier' });
    expect(namePicks(out, false)).toMatchObject({ evidence: 'later', honesty: 'earlier', coverage: 'same', overall: 'later' });
  });
  it('shows the answers in the order asked, without saying which run either is from', () => {
    const input = { earlierRecord: 'old', laterRecord: 'new', question: 'Fit?', earlier: 'one', later: 'two' };
    expect(comparePrompt({ ...input, earlierFirst: true })).toContain('<answer_A>\none\n</answer_A>\n\n<answer_B>\ntwo');
    const flipped = comparePrompt({ ...input, earlierFirst: false });
    expect(flipped).toContain('<answer_A>\ntwo\n</answer_A>\n\n<answer_B>\none');
    expect(flipped).not.toMatch(/earlier|later/);
    expect(comparePrompt({ ...input, earlierRecord: 'new', earlierFirst: true })).not.toContain('other_record');
  });
  it('counts the picks', () => {
    const rows = [true, false].map((earlierFirst) => ({ case: 'fit-x', rep: 1, earlierFirst, picks: namePicks(out, earlierFirst), reasoning: 'r' }));
    const md = compareReport(rows, 'run-1', 'run-2', 'j');
    expect(md).toContain('preferred in 1 of 2 comparisons');
    expect(md).toContain('the answer shown first won 2 of 2');
  });
});

describe('asking as the chat on the subscription', () => {
  it('puts earlier turns before the question, since Claude Code takes one prompt', () => {
    expect(chatPrompt('Has he used Go?', [])).toBe('Has he used Go?');
    expect(chatPrompt('And Go?', [{ role: 'user', content: 'Kafka?' }, { role: 'assistant', content: 'Not on the site.' }])).toBe(
      'Earlier in this conversation:\n\nVisitor: Kafka?\n\nYou: Not on the site.\n\nThe visitor now asks:\n\nAnd Go?',
    );
  });
});

describe('Claude Code on the subscription', () => {
  it('never gets an Anthropic API key, which would bill the API instead', () => {
    const saved = process.env.ANTHROPIC_API_KEY;
    process.env.ANTHROPIC_API_KEY = 'sk-test';
    try {
      expect(cleanEnv()).not.toHaveProperty('ANTHROPIC_API_KEY');
    } finally {
      if (saved === undefined) delete process.env.ANTHROPIC_API_KEY;
      else process.env.ANTHROPIC_API_KEY = saved;
    }
  });
});

describe('answers by Codex', () => {
  const call = (type: string, tool: string, extra = {}) => ({ type, item: { type: 'mcp_tool_call', server: 'razeenahmad', tool, arguments: {}, error: null, ...extra } });
  const done = { type: 'turn.completed', usage: { input_tokens: 1000, cached_input_tokens: 600, cache_write_input_tokens: 100, output_tokens: 50 } };
  const said = { type: 'item.completed', item: { type: 'agent_message', text: '{"on_topic":true}' } };
  it('reads the lookups in rounds, the answer, and each token once', () => {
    const both = [call('item.started', 'get_resume'), call('item.started', 'get_contact'), call('item.completed', 'get_resume'), call('item.completed', 'get_contact')];
    const a = answerFromCodex([...both, call('item.started', 'get_project'), call('item.completed', 'get_project', { status: 'failed' }), said, done], 'gpt-6.2-sol', 5);
    expect(a.toolCalls.map((t) => [t.name, t.round, t.isError])).toEqual([['get_resume', 0, false], ['get_contact', 0, false], ['get_project', 1, true]]);
    expect(a.structured).toEqual({ on_topic: true });
    expect(a.usage).toEqual({ input_tokens: 300, cache_read_input_tokens: 600, cache_creation_input_tokens: 100, output_tokens: 50 });
  });
  it('stops a run at the plan limit, and says when Codex failed', () => {
    const failed = (message: string) => () => answerFromCodex([{ type: 'turn.failed', error: { message } }], 'gpt-6.2-sol', 5);
    expect(failed("You've hit your usage limit.")).toThrow(UsageLimitError);
    expect(failed('stream disconnected')).toThrow('codex failed: stream disconnected');
  });
});
