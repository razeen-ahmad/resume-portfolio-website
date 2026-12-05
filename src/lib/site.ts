import raw from '../../generated/content.json';
import type { Content } from './schema.ts';

export const content = raw as Content;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmt = (d: string) => (d.length === 4 ? d : `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`);
export const period = (p: { start: string; end?: string }) =>
  p.end === p.start ? fmt(p.start) : `${fmt(p.start)} – ${p.end ? fmt(p.end) : 'Present'}`;
