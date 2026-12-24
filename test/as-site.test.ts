import { describe, expect, it } from 'vitest';
import { STEPS } from '../src/lib/chat-config.ts';
import { toolOfStep } from '../evals/as-site.ts';

describe("the eval's --site path", () => {
  it('reads which tool each lookup phrase stands for', () => {
    expect(toolOfStep(STEPS.get_project('rules engine'))).toBe('get_project');
    expect(toolOfStep(STEPS.find_experience('Kafka'))).toBe('find_experience');
    expect(toolOfStep(STEPS.get_resume)).toBe('get_resume');
    expect(toolOfStep(STEPS.get_contact)).toBe('get_contact');
    expect(toolOfStep('Thinking…')).toBeUndefined();
  });
});
