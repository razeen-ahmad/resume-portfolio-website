import { describe, it, expect } from 'vitest';
import { duration, monthCount, monthOf, monthsCovered, period } from '../src/lib/dates.ts';
import { content } from '../src/lib/content.ts';
import { computedDates, fullTimeExperience, roleDuration } from '../src/lib/lookups.ts';

const NOW = new Date('2026-12-06T12:00:00Z');

describe('durations', () => {
  it('count the start and end month both: Aug to Dec 2023 is 5 months', () => {
    expect(monthCount({ start: '2023-08', end: '2023-12' }, NOW)).toBe(5);
    expect(monthCount({ start: '2024-01', end: '2026-04' }, NOW)).toBe(28);
    expect(monthCount({ start: '2026-04', end: '2026-04' }, NOW)).toBe(1);
  });
  it('count a role with no end up to the current month', () => {
    expect(monthCount({ start: '2026-04' }, NOW)).toBe(9);
    expect(monthOf(NOW)).toBe('Dec 2026');
  });
  it("don't count a period with a year alone", () => {
    expect(monthCount({ start: '2020', end: '2022' }, NOW)).toBeUndefined();
    expect(monthCount({ start: '2026', end: '2026-12' }, NOW)).toBeUndefined();
  });
  it('read as years and months', () => {
    expect([0, 1, 5, 12, 13, 28, 41].map(duration)).toEqual(
      ['0 months', '1 month', '5 months', '1 year', '1 year 1 month', '2 years 4 months', '3 years 5 months'],
    );
  });
});

describe('months covered', () => {
  it('count a promotion month once: 5 + 28 + 9 months of roles cover 41 months', () => {
    const roles = [{ start: '2023-08', end: '2023-12' }, { start: '2024-01', end: '2026-04' }, { start: '2026-04' }];
    expect(monthsCovered(roles, NOW)).toBe(41);
  });
  it('leave a gap between roles out', () => {
    expect(monthsCovered([{ start: '2020-01', end: '2020-03' }, { start: '2021-01', end: '2021-02' }], NOW)).toBe(5);
  });
  it('refuse a period with a year alone rather than leave it out of the total', () => {
    expect(() => monthsCovered([{ start: '2024-01' }, { start: '2020', end: '2022' }], NOW)).toThrow(/2020 – 2022/);
  });
});

describe('full-time experience in the record', () => {
  it('is 3 years 5 months as of Dec 2026, from Aug 2023, with the early block left out', () => {
    expect(fullTimeExperience(content, NOW)).toMatchObject({
      total: '3 years 5 months',
      period: 'Aug 2023 – Present',
      as_of: 'Dec 2026',
      excludes: 'Internships: Early experience, 2020 – 2022',
    });
  });
  it('gives each dated role its duration and the early roles none', () => {
    const byId = Object.fromEntries(content.timeline.chapters.flatMap((ch) => ch.roles).map((r) => [r.id, roleDuration(r, NOW)]));
    expect(byId).toEqual({
      'amazon-sde2': '9 months',
      'amazon-sde1': '2 years 4 months',
      'att-tdp': '5 months',
      'amazon-intern': undefined,
      usbank: undefined,
      'carlson-funds': undefined,
    });
  });
});

describe("the judge's computed dates", () => {
  it('hold the same durations the tools serve', () => {
    const d = computedDates(content, NOW);
    expect(d.full_time_experience.total).toBe('3 years 5 months');
    expect(d.employers).toEqual([
      { group: 'Amazon payments', period: 'Jan 2024 – Present', duration: '3 years' },
      { group: 'AT&T', period: 'Aug 2023 – Dec 2023', duration: '5 months' },
    ]);
    expect(d.roles.map((r) => r.duration)).toEqual(['9 months', '2 years 4 months', '5 months']);
  });
});

describe('period', () => {
  it('formats months, years and the present', () => {
    expect(period({ start: '2024-01', end: '2026-04' })).toBe('Jan 2024 – Apr 2026');
    expect(period({ start: '2026-04' })).toBe('Apr 2026 – Present');
    expect(period({ start: '2020', end: '2022' })).toBe('2020 – 2022');
  });
});
