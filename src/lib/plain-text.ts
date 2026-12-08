// The chat shows answers as plain text (the Ask page sets textContent). Claude is told not to use markdown,
// but Sonnet sometimes does anyway, so the answer step passes what it wrote through here: the visitor, the
// chat history and any eval of the chat all see the same plain text. Tables are left as they are.

const line = (s: string) =>
  s
    .replace(/^\s{0,3}#{1,6}\s+(.*?)[\s#]*$/, '$1') // "## Where he matches" -> "Where he matches"
    .replace(/^(\s*)>\s?/, '$1') // quote
    .replace(/^(\s*)[*+•]\s+/, '$1- '); // "* item" -> "- item"

export function plainText(s: string): string {
  return s
    .split('\n')
    .filter((l) => !/^\s*```/.test(l) && !/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) // code fences, "---" rules
    .map(line)
    .join('\n')
    .replace(/\*\*(?=\S)(.+?)(?<=\S)\*\*/g, '$1') // **bold**
    .replace(/(^|[^*\w])\*(?=\S)([^*\n]+?)(?<=\S)\*(?![*\w])/g, '$1$2') // *italic*, not "3 * 4"
    .replace(/`([^`\n]+)`/g, '$1') // `code`
    .replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (_, text: string, url: string) => {
      const target = url.replace(/^mailto:/, '');
      return text === target ? text : `${text} (${target})`;
    })
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
