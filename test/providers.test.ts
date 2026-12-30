// The one file a provider lives in: what a switch needs, and what it must not break.
import { describe, expect, it } from 'vitest';
import { ANSWER } from '../src/lib/chat-config.ts';
import { callCostUsd } from '../src/lib/cost.ts';
import { connect, PRICES, PROVIDERS, providerOf } from '../src/lib/providers.ts';
import { PICK } from '../src/lib/resume-pick.ts';

describe('providers', () => {
  it('has the models in use, each with a price, so the spending cap can count them', () => {
    for (const model of [ANSWER.model, PICK.model]) {
      expect(providerOf(model).models).toHaveProperty(model);
      expect(callCostUsd(model, { input_tokens: 1000, output_tokens: 1000 })).toBeGreaterThan(0);
    }
  });
  it('lists each model under one provider, with whole prices and pages the privacy page can link to', () => {
    const names = Object.values(PROVIDERS).flatMap((p) => Object.keys(p.models));
    expect(new Set(names).size).toBe(names.length);
    for (const p of Object.values(PRICES)) for (const usd of [p.input, p.output, p.cacheRead, p.cacheWrite]) expect(usd).toBeGreaterThan(0);
    for (const { privacy } of Object.values(PROVIDERS)) for (const url of [privacy.terms, privacy.retention]) expect(url).toMatch(/^https:\/\//);
  });
  it('connects only with that provider\'s key, and refuses a model it does not know', () => {
    expect(connect(ANSWER.model, {})).toBeNull();
    expect(connect(ANSWER.model, { [providerOf(ANSWER.model).key]: 'test' })).not.toBeNull();
    expect(() => providerOf('no-such-model')).toThrow('providers.ts');
  });
});
