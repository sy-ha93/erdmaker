/** The six white space characters of appendix B. */
const SPACES = /[ \t\n\r\f\v]+/;
const SPACE_CHARACTERS: ReadonlySet<string> = new Set([
  ' ',
  '\t',
  '\n',
  '\r',
  '\f',
  '\v',
]);
/** Quotes and comment marks: a text with one is left as written (appendix B row 1). */
const UNTOUCHABLE = /['"`#]|--|\/\*/;

/** `A`–`Z` as `a`–`z`; every other character as it is. */
export const asciiLower = (text: string): string =>
  text.replace(/[A-Z]/g, (letter) =>
    String.fromCharCode(letter.charCodeAt(0) + 32),
  );

/** Without the white space of appendix B at its start and end. */
export function trimSpaces(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && SPACE_CHARACTERS.has(text[start]!)) start += 1;
  while (end > start && SPACE_CHARACTERS.has(text[end - 1]!)) end -= 1;
  return text.slice(start, end);
}

/** The words of a text: the pieces between runs of white space (appendix B). */
export const wordsOf = (text: string): string[] => {
  const trimmed = trimSpaces(text);
  return trimmed === '' ? [] : trimmed.split(SPACES);
};

/** Whether the text holds a quote or a comment mark (appendix B row 1). */
export const untouchable = (text: string): boolean => UNTOUCHABLE.test(text);

/**
 * The text as written (appendix B rows 1 and 7), with `identity` when it
 * holds one of the auto increment words of the dialect, in any ASCII case.
 */
export function asWritten(
  text: string,
  words: readonly string[],
): { text: string; identity?: true } {
  const lower = asciiLower(text);
  return words.some((word) => lower.includes(word))
    ? { text, identity: true }
    : { text };
}
