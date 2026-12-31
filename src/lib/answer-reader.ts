// Reads an answer while the model is still writing it, so the page can show each match as soon as it's finished
// (Razeen, 2026-12-30). The answer is one JSON object: whenever another item in it closes, what's written so far,
// closed off, is an answer with the items finished to that point.
import type { ModelAnswer } from './cited-answer.ts';

/** Give the result each piece of text as it arrives. `on` gets the answer so far, each time it holds one more item. */
export function answerReader(on: (soFar: ModelAnswer) => void): (piece: string) => void {
  let text = '';
  let at = 0;
  let inString = false;
  let escaped = false;
  let seen = 0;
  const open: string[] = []; // what closes each object and list still open
  return (piece) => {
    text += piece;
    for (; at < text.length; at++) {
      const ch = text[at];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
      } else if (ch === '"') inString = true;
      else if (ch === '{') open.push('}');
      else if (ch === '[') open.push(']');
      else if (ch === '}' || ch === ']') {
        open.pop();
        // An object just inside the answer (core_work), or inside one of its lists (an item).
        if (ch === '}' && (open.length === 1 || open.length === 2)) finished(text.slice(0, at + 1) + [...open].reverse().join(''));
      }
    }
  };
  function finished(json: string) {
    let a: Partial<ModelAnswer>;
    try {
      a = JSON.parse(json);
    } catch {
      return; // not the JSON expected: the whole answer's own check deals with it
    }
    const items = a.items ?? [];
    const count = items.length + (a.core_work ? 1 : 0);
    if (count <= seen) return; // a follow-up, not a match
    seen = count;
    on({ ...a, items } as ModelAnswer);
  }
}
