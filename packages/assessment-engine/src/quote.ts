/**
 * The quote check for AI judgements of written answers. A quote counts only if it appears in the
 * candidate's answer, after both are normalised the same way: Unicode NFC, curly quotes and dashes
 * turned into plain ones, and every run of whitespace turned into one space. Case must match, and
 * paraphrases or joined fragments never match.
 */

const QUOTE_FOLD: Record<string, string> = {
  "‘": "'", "’": "'", "‚": "'", "‛": "'",
  "“": '"', "”": '"', "„": '"', "‟": '"', "«": '"', "»": '"',
  "‐": "-", "‑": "-", "‒": "-", "–": "-", "—": "-", "―": "-", "−": "-",
};

interface Folded {
  text: string;
  /** For each character of `text`, where it starts and ends in the original string. */
  starts: number[];
  ends: number[];
}

function fold(original: string): Folded {
  let text = "";
  const starts: number[] = [];
  const ends: number[] = [];
  let i = 0;
  while (i < original.length) {
    const ch = original[i]!;
    if (/\s/.test(ch)) {
      let j = i;
      while (j < original.length && /\s/.test(original[j]!)) j += 1;
      text += " ";
      starts.push(i);
      ends.push(j);
      i = j;
      continue;
    }
    text += QUOTE_FOLD[ch] ?? ch;
    starts.push(i);
    ends.push(i + 1);
    i += 1;
  }
  return { text, starts, ends };
}

/** The NFC form used for both the answer sent to the AI and the excerpts stored from it. */
export function normaliseAnswerText(answer: string): string {
  return answer
    .normalize("NFC")
    // Zero-width and other invisible format characters, and control characters except tab and new lines.
    .replace(/[​-‏⁠-⁤﻿‪-‮⁦-⁩]/g, "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
}

/**
 * Finds `quote` in `answer` and returns the matching text exactly as it is in the answer (after
 * `normaliseAnswerText`), or null when the quote is not there.
 */
export function findQuote(answer: string, quote: string): string | null {
  const source = normaliseAnswerText(answer);
  const needle = fold(normaliseAnswerText(quote).trim()).text;
  if (!needle) return null;
  const haystack = fold(source);
  const at = haystack.text.indexOf(needle);
  if (at < 0) return null;
  return source.slice(haystack.starts[at], haystack.ends[at + needle.length - 1]).trim();
}
