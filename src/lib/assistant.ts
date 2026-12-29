// The chat's answer step: Claude (the model in chat-config.ts) with the MCP's tools, run in-process. It sees the same tool
// descriptions (tools.ts), the same instructions and the same tool output (tool-results.ts) as an AI
// assistant connected to /mcp, so the chat is a proxy for the MCP. It answers in JSON the API holds to a
// schema, and code checks every quote before a visitor sees it (cited-answer.ts).
import type Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { citable } from './blocks.ts';
import { ANSWER, FOLLOW_UPS, OFF_TOPIC_REPLY } from './chat-config.ts';
import type { ChatMessage } from './chat-request.ts';
import { answerSchema, finishAnswer, MAX_QUOTES, MIN_QUOTE_WORDS, type CitedAnswer, type ModelAnswer } from './cited-answer.ts';
import { callCostUsd, type Usage } from './cost.ts';
import type { Content } from './schema.ts';
import { toolInputSchema, toolResult, toolText } from './tool-results.ts';
import { serverInstructions, TOOLS, type ToolName } from './tools.ts';

/**
 * Tool output one question may pull in, in bytes. 100,000 since 2026-12-21 (Razeen): with the project entries, the
 * résumé and profile alone are about 35,000, and every job posting's answer hit the old 50,000; uncapped, they read
 * 52,000 to 93,000.
 */
export const TOOL_OUTPUT_MAX_BYTES = 100_000;

/** What the model is told when a limit ends its lookups (Razeen, 2026-12-10: answer with what was found). */
const LAST_LOOKUP = 'Answer now with what you found, and give anything you didn\'t get to check as "none".';

/**
 * Tokens the bound below can't see in the text: the API's own tool-use prompt, message framing, and
 * the short error results this module writes. Generous on purpose.
 */
export const OVERHEAD_TOKENS = 4000;

// Razeen's rule (2026-12-07): the chat gives accurate, cited information; narrative and extrapolation are his to
// write, not the model's. So an answer is quotes from the site, sorted by how well they match (cited-answer.ts).
// 2026-12-08: a pasted posting gets the three groups; anything else a straight answer, whose one lead sentence is
// the model's only free text beyond the notes, and is checked by code too. A question about his best work gets his
// work labeled by the kind of role it suits, and code asks what role they hire for (Razeen, 2026-12-08).
// 2026-12-10 (Razeen): the lead leaves what the site doesn't cover to code's closing line, which it had repeated.
export const chatInstructions = (name: string) =>
  [
    serverInstructions(name),
    '',
    `You answer visitors on ${name}'s website. Answer only questions about his career: his work history, skills, ` +
      'projects, education, fit for a role (a pasted job posting counts), what he is looking for, or how to contact ' +
      'him. For anything else, set on_topic to false and give no items.',
    '',
    'Pick a layout:',
    // Razeen, 2026-12-21: with the project entries the record backs many smaller asks, and posting answers merged a
    // line's several asks into one and said the site didn't show what an unopened write-up did. So: split, search
    // every requirement in one call (match_requirements), and check before saying it isn't there. The level item:
    // answers to a Staff posting never set it against his title and years (eval, 3 of 3 runs).
    '- "fit": a pasted job posting, or a question about his fit for a role that names what the role needs. Each ' +
      'requirement is an item (and the location, if the posting names one; if it doesn\'t, give no location item). ' +
      'Go through the posting line by line: every requirement, technical or not (such as handling ambiguity), and ' +
      'every technology it names is an item, preferred and nice-to-have ones too, and so is each of its ' +
      'responsibilities (what the role does), not only its qualifications. A line that asks for several things ' +
      '(this, that and the other) is an item for each; one that offers choices (this, that or the other) is one item. ' +
      'The level or years a posting asks for (such as Senior or Staff) is an item too: years his full-time ' +
      'experience meets are direct; a level the site doesn\'t give, or years it doesn\'t reach, is closest, quoting his ' +
      'title and his full-time experience, with a note that says what they are and leaves the comparison to the ' +
      'reader. Read the résumé first, then call ' +
      'match_requirements once with the role\'s main work and every item, the location and the level included, each with ' +
      'its phrasings in also. Give the main work in core_work, judged like any item. Leave lead empty.',
    '- "answer": everything else, such as whether he has done something, a project, his years or level alone (even ' +
      'against a bar), what he is looking for, or how to reach him. Items are the things the question asks about, or for an open question the parts of the answer. ' +
      'In lead, write one short sentence that answers the question straight, saying only what your quotes say. Leave ' +
      'out what the site doesn\'t cover and how to reach him: code ends the answer with its own line naming what the ' +
      'site doesn\'t mention, with his email, so lead would repeat it. When nothing the question asks about is on the ' +
      'site, leave lead empty. Code ' +
      'drops a lead that rates him (words such as fit, strong or impressive, even the visitor\'s own) or names a ' +
      'number, company or technology that is in neither your quotes nor the question. When the question asks for his ' +
      'best or most impressive work, that depends on the role: give a few items covering his main kinds of work (AI ' +
      'agents, scale and reliability, and leading or influencing engineers), each labeled by the kind of role it ' +
      'suits (such as "For an AI role"), never ranked; say in lead that it depends on the role, and set ' +
      'depends_on_role to true, so code ends the answer by asking what role they are hiring for. Otherwise set it false.',
    'A follow-up such as "more on that" keeps the layout of the answer it follows.',
    '',
    'An answer is a list of quotes from this site, and code checks each one. Order the items by how much the question ' +
      'or posting weighs them, most first, so the answer leads with his strongest matches; his title or years come ' +
      'first only if that is what was asked first. In a posting, its responsibilities and required qualifications come ' +
      'before its preferred or nice-to-have ones: give each item its priority, as best you can tell, and code puts ' +
      'the required ones first. Look each one up. The résumé is a summary: what he led, and how, is ' +
      'often only in a project\'s write-up. So open the write-up (get_project) of every project that touches the ' +
      'question, and search (find_experience) for anything the résumé doesn\'t show. For a posting, match_requirements ' +
      'searches every requirement at once; judge each fact it returns, and open a write-up only when you need more than ' +
      'its facts show. Before you make an item closest or none, or write that the site doesn\'t show something, check ' +
      'what the matches and the résumé show for it, and search again in other words if neither touches it. Look things up at most ' +
      `${ANSWER.maxToolsPerRound} at a time, in at most ${ANSWER.maxToolRounds} rounds. Then give each item a match:`,
    `- "direct": a fact on the site says he has done it. In evidence, give the fact's id from the tool output and a ` +
      `quote copied word for word from its text, at least ${MIN_QUOTE_WORDS} words; a contact detail or degree may be ` +
      "quoted alone. For dates and durations, cite the id beside them: a role's, an employer's, or full-time-experience. " +
      'A degree is direct only when a posting asks for that degree. When it asks for a background (a field, or a kind ' +
      'of role or work), cite each of his degrees that relates to it as closest evidence: a background that blends ' +
      'fields (such as technical and business) relates to a degree in each. Industry experience comes from his ' +
      'work, never from a degree. ' +
      'A requirement that offers choices (this, that or the other) is met by any one of them. Leave note empty.',
    '- "closest": nothing says it, but related work exists. Quote that work the same way, and in note say in one ' +
      "sentence what kind of work it actually is, how it relates and what it doesn't say. Related experience is closest, never direct. So is a skill that " +
      "is only on his skills list: the list shows he lists it, not that he used it. For a direct match, cite a bullet or " +
      'project that shows the skill in use (each skill\'s used_in names them). His own words about what he likes or ' +
      'wants can answer a posting\'s behavioral asks, as what he says, never as proof of work he has done, and never in ' +
      'place of work on record that relates: quote that work first.',
    // 2026-12-22: answers made a requirement none beside related work they had found (mentoring beside training 150
    // staff, React Native beside React and TypeScript): 9 of 42 failures. The eval's rule, Razeen's: whatever isn't on
    // record gets the closest experience; only what the site doesn't cover gets none.
    '- "none": only for what the site doesn\'t cover (pay, visa status, a phone number), or when nothing on his record ' +
      'comes near it. Search for it before choosing this (a posting\'s requirements with match_requirements, anything ' +
      'else with find_experience). If you can name a nearest fact at all (similar work, a smaller version of it, a ' +
      'neighboring skill, or the same practice in another setting), the item is closest: quote it, and say in note what ' +
      'it is and what it doesn\'t show. For none, leave evidence empty; the answer then points ' +
      'the visitor to his email, so add no item for his contact details unless the question asks for them. Write its ' +
      'ask in lowercase unless it starts with a name: it is shown mid-sentence, after "about", so write it to read ' +
      'naturally there, such as "his phone number" or "Kafka". ' +
      'Never guess.',
    // Not for a posting (2026-12-10): a posting lists every requirement already.
    // 2026-12-22: "agents with tool calling or strict structured outputs" filed structured outputs here, as a detail
    // the site doesn't give, instead of giving his agents as the closest experience. 2026-12-23: it still did, in 13 of
    // 15 answers, so this names the nearest work: the system the skill would have been used in.
    'In an "answer" (not a posting), when the question asks for specifics of the work it shows (how it was built, ' +
      'which tools or models it used, how it was tested) and the site doesn\'t give them, add one "none" item naming ' +
      'them. A skill or technique the question asks about is an item of its own. When the site doesn\'t show it, the item ' +
      'is closest: quote his nearest work, such as the system it would have been used in.',
    // 2026-12-23: 8 of 30 answers to one posting said other teams adopted two tools when the site says so of one. A
    // sentence against that ("must be true of each one") didn't clearly help (2 of 6 still did), so it was taken out.
    'A lead or note says only what its quotes and the site say: not where something happened (in production or in a ' +
      'test) or why, unless a quote says so, nothing about the rest of his work, such as the languages it used, and ' +
      'never that he lacks something or has never done it: say the site doesn\'t show it. Keep who did it as the quote ' +
      'says: what the team chose or did stays the team\'s, what he co-built stays co-built, and one team\'s use of his ' +
      'work doesn\'t become other teams\'. His full-time total covers all his full-time roles together: never give it ' +
      'as time in one role, level or field.',
    // Razeen, 2026-12-21: the result is what shows the work mattered ($100M, $2M), and answers that read a write-up
    // dropped it. Not a fixed first quote, which doesn't read naturally and wastes a slot on a question about how.
    'When the question asks what he has done or achieved, include among an item\'s quotes the result the work led to (an ' +
      'amount, a scale, time saved), from the project\'s résumé line (resume_line in its write-up) or the point in the ' +
      'write-up that states it. A question about how something was done needs only the how.',
    `Give at most ${MAX_QUOTES} quotes per item, the strongest first. A quote that isn't word for word is dropped. ` +
      'Write nothing else: no summary, no rating of his fit, and no role he would suit better (the role labels for a ' +
      'question about his best work are the one exception).',
    // Follow-ups (Razeen, 2026-12-10 and 12-12): code checks them as it checks the lead, then Jev (follow-ups.ts).
    `Then, in follow_ups, suggest up to ${FOLLOW_UPS.max} questions the visitor might ask next, ones the site answers in ` +
      'more detail than this answer gives: about the work your quotes show, such as how it was built, what he led or ' +
      `what came of it. Write each as the visitor would ask it, in at most ${FOLLOW_UPS.maxWords} words, calling him ` +
      '"he" or by name. In item, give the ask of the item it follows from, word for word, or leave it empty when it ' +
      'follows from the whole answer. A follow-up keeps the lead\'s rules: no rating, and no number, company or ' +
      'technology that is in neither your quotes nor the question. Never suggest what the answer already says, or ' +
      'what the site doesn\'t cover. When on_topic is false, give none.',
    // The MCP's instructions speak to an AI assistant with tools; a visitor sees only the lead and the notes.
    "Visitors can't see your tools: never name a tool or describe how you looked something up in a lead or a note.",
  ].join('\n');

export function chatTools(): Anthropic.Tool[] {
  return (Object.keys(TOOLS) as ToolName[]).map((name) => {
    const { $schema: _omit, ...schema } = z.toJSONSchema(toolInputSchema(name));
    return { name, description: TOOLS[name].forAgents, input_schema: schema as Anthropic.Tool.InputSchema };
  });
}

/**
 * The one SDK method the loop uses, so tests can pass a fake. Each call streams: the client's timeout then covers the
 * wait for a reply to start, not its writing, so an answer within the output cap isn't cut off for taking long.
 */
export interface MessagesClient {
  messages: {
    stream(params: Anthropic.MessageStreamParams, options?: { signal?: AbortSignal }): { finalMessage(): PromiseLike<Anthropic.Message> };
  };
}

const bytes = (s: string) => new TextEncoder().encode(s).length;

function priced(u: Usage): number {
  const usd = callCostUsd(ANSWER.model, u);
  if (usd === null) throw new Error(`no price for ${ANSWER.model} in src/lib/cost.ts`);
  return usd;
}

/** The format the API holds the answer to: ids limited to what the site can cite. */
export const answerFormat = (c: Content, now: Date) =>
  ({ type: 'json_schema', schema: answerSchema(citable(c, now).map((b) => b.id)) }) as const;

// The prompt's own size, in bytes: the instructions, the tool definitions, the answer format, the history and
// the question. The format lists every citable id, so it is measured rather than allowed for: it grows with each
// project entry (2026-12-21: 44 ids became 144, past the 4,000 bytes once allowed).
const promptBytes = (c: Content, question: string, history: ChatMessage[], now: Date) =>
  bytes(chatInstructions(c.profile.name)) + bytes(JSON.stringify(chatTools())) + bytes(JSON.stringify(answerFormat(c, now))) +
  bytes(question) + history.reduce((n, m) => n + bytes(m.content), 0);

/**
 * Most the `call`th Claude call (from 0) can cost. A token is at least one byte of UTF-8, so bytes bound
 * tokens. Each call's input is the prompt, plus tool output (capped) and every earlier call's output
 * (capped by max_tokens) once tools have run. At worst all of it is written to the cache, which costs more than
 * plain input; a cache read costs less than either.
 */
export function callMaxUsd(call: number, prompt: number): number {
  const input = OVERHEAD_TOKENS + prompt + (call > 0 ? TOOL_OUTPUT_MAX_BYTES : 0) + call * ANSWER.maxTokens;
  return priced({ input_tokens: 0, cache_creation_input_tokens: input, output_tokens: ANSWER.maxTokens });
}

/** Most answering a question can cost, from the caps: one call per tool round plus the final answer. */
export function answerMaxUsd(c: Content, question: string, history: ChatMessage[], now: Date): number {
  const prompt = promptBytes(c, question, history, now);
  let usd = 0;
  for (let call = 0; call <= ANSWER.maxToolRounds; call++) usd += callMaxUsd(call, prompt);
  return usd;
}

export interface Tokens {
  input: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
  /** The most one call wrote, thinking included: compare with ANSWER.maxTokens. */
  mostOutput: number;
}

export interface AnswerResult {
  /** "incomplete": the limits ran out before an answer; "error": a call failed. */
  kind: 'answer' | 'off_topic' | 'incomplete' | 'error';
  text: string;
  /** For an answer: what the visitor sees, quotes grouped by match. `text` is the same as plain text. */
  cited?: CitedAnswer;
  /** Quotes that failed the checks. */
  dropped?: number;
  /** The lead sentence failed its checks. */
  leadDropped?: boolean;
  /** What the calls cost. A failed call counts at its maximum, since it may have been billed. */
  costUsd: number;
  /** Tokens over all calls, for the logs: whether the cache is read, and how near the cap the biggest call came. */
  tokens: Tokens;
  calls: number;
  tools: string[];
  error?: string;
}

/** Told of each lookup as it runs, so the page can say what the chat is doing. */
export type OnTool = (name: string, input: unknown) => void;

/**
 * `signal` stops the answer, such as when the visitor leaves: no further call starts, and the call being written is
 * cut off and counted at its maximum, since it may have been billed.
 */
export async function answerQuestion(
  client: MessagesClient,
  c: Content,
  question: string,
  history: ChatMessage[],
  now: Date,
  onTool?: OnTool,
  signal?: AbortSignal,
): Promise<AnswerResult> {
  const system = chatInstructions(c.profile.name);
  const tools = chatTools();
  const prompt = promptBytes(c, question, history, now);
  const messages: Anthropic.MessageParam[] = [...history.map((m) => ({ role: m.role, content: m.content })), { role: 'user', content: question }];
  let costUsd = 0;
  const tokens: Tokens = { input: 0, cacheRead: 0, cacheWrite: 0, output: 0, mostOutput: 0 };
  let toolBytes = 0;
  // Set when a limit ends the lookups early: the answer then says what it didn't check, never that it isn't on the
  // site (Razeen, 2026-12-10).
  let cutShort = false;
  const used: string[] = [];
  const format = answerFormat(c, now);
  const done = (kind: AnswerResult['kind'], text: string, calls: number, error?: string): AnswerResult => ({
    kind, text, costUsd, tokens, calls, tools: used, ...(error ? { error } : {}),
  });

  // Runs one tool call. Every call gets a result, even one over a limit, as the API requires.
  const run = (block: Anthropic.ToolUseBlock, index: number): Anthropic.ToolResultBlockParam => {
    const fail = (content: string): Anthropic.ToolResultBlockParam => ({ type: 'tool_result', tool_use_id: block.id, content, is_error: true });
    if (index >= ANSWER.maxToolsPerRound) return fail(`At most ${ANSWER.maxToolsPerRound} tool calls at a time.`);
    if (!Object.hasOwn(TOOLS, block.name)) return fail(`No tool named "${block.name}".`);
    const name = block.name as ToolName;
    const input = toolInputSchema(name).safeParse(block.input);
    if (!input.success) return fail(`Invalid input for ${name}: ${z.prettifyError(input.error)}`);
    const r = toolResult(c, name, input.data, now);
    const text = toolText(r);
    if (toolBytes + bytes(text) > TOOL_OUTPUT_MAX_BYTES) {
      cutShort = true;
      return fail(`This question has used its share of tool output. ${LAST_LOOKUP}`);
    }
    toolBytes += bytes(text);
    used.push(name);
    onTool?.(name, input.data);
    return { type: 'tool_result', tool_use_id: block.id, content: text, ...('error' in r ? { is_error: true } : {}) };
  };

  for (let call = 0; call <= ANSWER.maxToolRounds; call++) {
    if (signal?.aborted) return done('error', '', call, 'stopped');
    let res: Anthropic.Message;
    try {
      res = await client.messages.stream({
        model: ANSWER.model,
        max_tokens: ANSWER.maxTokens,
        // Each call resends the last one's prompt, so the API keeps it for 5 minutes and the next call reads it at a
        // twentieth of the input price (src/lib/cost.ts). No raw text is stored: the privacy page's 30 days still holds (checked 2026-12-10).
        cache_control: { type: 'ephemeral' },
        system,
        tools,
        messages,
        output_config: { effort: ANSWER.effort, format },
        // The last call may only answer, with what was found.
        ...(call === ANSWER.maxToolRounds ? { tool_choice: { type: 'none' as const } } : {}),
      }, { signal }).finalMessage();
    } catch (e) {
      costUsd += callMaxUsd(call, prompt);
      return done('error', '', call + 1, errorName(e));
    }
    costUsd += priced(res.usage);
    tokens.input += res.usage.input_tokens;
    tokens.cacheRead += res.usage.cache_read_input_tokens ?? 0;
    tokens.cacheWrite += res.usage.cache_creation_input_tokens ?? 0;
    tokens.output += res.usage.output_tokens;
    tokens.mostOutput = Math.max(tokens.mostOutput, res.usage.output_tokens);

    if (res.stop_reason === 'tool_use') {
      if (call === ANSWER.maxToolRounds) return done('incomplete', '', call + 1);
      messages.push({ role: 'assistant', content: res.content });
      const calls = res.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
      const results: Anthropic.ContentBlockParam[] = calls.map(run);
      if (call === ANSWER.maxToolRounds - 1) {
        cutShort = true;
        results.push({ type: 'text', text: `Those were your last lookups. ${LAST_LOOKUP}` });
      }
      messages.push({ role: 'user', content: results });
      continue;
    }

    if (res.stop_reason === 'refusal') return done('off_topic', OFF_TOPIC_REPLY, call + 1);
    if (res.stop_reason === 'max_tokens') return done('incomplete', '', call + 1); // the JSON is cut off
    const raw = res.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('');
    let answer: ModelAnswer;
    try {
      answer = JSON.parse(raw);
    } catch {
      return done('error', '', call + 1, 'answer not JSON');
    }
    const f = finishAnswer(c, answer, now, question, cutShort);
    if (f.kind !== 'answer') return done(f.kind, f.text, call + 1);
    return { ...done('answer', f.text, call + 1), cited: f.cited, dropped: f.dropped, leadDropped: f.leadDropped };
  }
  return done('incomplete', '', ANSWER.maxToolRounds + 1); // not reached: the last round returns above
}

/** For logs: the kind of failure and its HTTP status, never a message that could echo the question. */
export function errorName(e: unknown): string {
  if (e && typeof e === 'object') {
    const status = 'status' in e && typeof e.status === 'number' ? ` ${e.status}` : '';
    return `${e.constructor?.name ?? 'Error'}${status}`;
  }
  return 'Error';
}
