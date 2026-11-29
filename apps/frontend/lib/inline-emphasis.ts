/**
 * Deterministic inline bold scan-anchor parser (`**...**`) for Chinese academic survey reports.
 *
 * Parses balanced `**([^*\r\n]{1,60}?)**` scan anchors strictly outside `$...$` / `$$...$$`
 * math formulas and `[[...]]` cross-reference / citation tokens while preserving statistical
 * significance asterisks (`*p < 0.05`, `**p < 0.01`, `***p < 0.001`, `0.642***`, `0.418**`).
 */

export type InlineEmphasisSegment = {
  text: string;
  bold: boolean;
};

/** Protected math (`$$...$$`, `$...$`) and reference tokens (`[[...]]`) never enter bold parsing. */
const PROTECTED_INLINE_SPAN_RE =
  /(\$\$[\s\S]+?\$\$|(?<!\\)\$(?=\S)(?:\\\$|[^$\r\n])+?(?<=\S)(?<!\\)\$|\[\[[^\]\r\n]{1,120}\]\])/gu;

const LEADING_SEPARATOR_PUNCT_RE = /^[,，;；。:：!！?？、)）\]｝》”’]/u;
const P_VALUE_SIGNIFICANCE_RE = /^[pP]\s*(?:[<≤=＜]|&lt;|值\s*[<≤=＜])/u;
const TRAILING_DECIMAL_COEFF_RE = /\d\.\d+%?$/u;
const TRAILING_NUMBER_BEFORE_PAREN_RE = /\d%?$/u;
const MEANINGFUL_ANCHOR_CONTENT_RE = /[0-9A-Za-z\u00C0-\u024F\u0370-\u03FF\u4E00-\u9FFF]/u;

function appendSegment(out: InlineEmphasisSegment[], text: string, bold: boolean): void {
  if (!text) return;
  const last = out.at(-1);
  if (!bold && last && !last.bold) {
    last.text += text;
    return;
  }
  out.push({ text, bold });
}

function isStatisticalOpenGuardTriggered(slice: string, openIndex: number): boolean {
  const afterOpen = slice.slice(openIndex + 2);
  if (!afterOpen || /^[\s\r\n]/u.test(afterOpen)) return true;
  if (LEADING_SEPARATOR_PUNCT_RE.test(afterOpen)) return true;
  if (P_VALUE_SIGNIFICANCE_RE.test(afterOpen)) return true;

  const beforeOpen = slice.slice(0, openIndex);
  if (TRAILING_DECIMAL_COEFF_RE.test(beforeOpen)) return true;
  if (TRAILING_NUMBER_BEFORE_PAREN_RE.test(beforeOpen) && /^[（(]/u.test(afterOpen)) return true;
  return false;
}

function scanPlainSlice(slice: string, out: InlineEmphasisSegment[]): void {
  let plainStart = 0;
  let i = 0;

  while (i < slice.length) {
    if (slice[i] !== '*') {
      i++;
      continue;
    }

    let starEnd = i;
    while (starEnd < slice.length && slice[starEnd] === '*') starEnd++;
    const starCount = starEnd - i;

    // Single `*` (`*p < 0.05`) and triple+ `***` (`***p < 0.001`, `0.642***`) are atomic plain runs.
    if (starCount !== 2) {
      i = starEnd;
      continue;
    }

    if (isStatisticalOpenGuardTriggered(slice, i)) {
      i += 2;
      continue;
    }

    const contentStart = i + 2;
    const maxEnd = Math.min(slice.length, contentStart + 61);
    let j = contentStart;
    let matchedClose = -1;

    while (j < maxEnd) {
      const ch = slice[j];
      if (ch === '\r' || ch === '\n') break;
      if (ch === '*') {
        let closeEnd = j;
        while (closeEnd < slice.length && slice[closeEnd] === '*') closeEnd++;
        if (closeEnd - j === 2) {
          const inner = slice.slice(contentStart, j);
          const afterClose = slice.slice(closeEnd);
          if (
            inner.length >= 1 &&
            inner.length <= 60 &&
            !/\s$/u.test(inner) &&
            !P_VALUE_SIGNIFICANCE_RE.test(afterClose) &&
            MEANINGFUL_ANCHOR_CONTENT_RE.test(inner)
          ) {
            matchedClose = j;
          }
        }
        // Inner span cannot contain `*`: stop scanning on the first asterisk run either way.
        break;
      }
      j++;
    }

    if (matchedClose !== -1) {
      if (i > plainStart) {
        appendSegment(out, slice.slice(plainStart, i), false);
      }
      appendSegment(out, slice.slice(contentStart, matchedClose), true);
      i = matchedClose + 2;
      plainStart = i;
    } else {
      i += 2;
    }
  }

  if (plainStart < slice.length) {
    appendSegment(out, slice.slice(plainStart), false);
  }
}

/**
 * Splits `text` into plain and bold (`**...**`) runs without touching `$...$` math,
 * `[[...]]` reference tokens, or statistical significance stars.
 */
export function splitInlineBold(text: string): InlineEmphasisSegment[] {
  if (!text) return [];
  const out: InlineEmphasisSegment[] = [];
  let last = 0;

  for (const match of text.matchAll(PROTECTED_INLINE_SPAN_RE)) {
    const start = match.index ?? 0;
    if (start > last) {
      scanPlainSlice(text.slice(last, start), out);
    }
    appendSegment(out, match[0], false);
    last = start + match[0].length;
  }

  if (last < text.length) {
    scanPlainSlice(text.slice(last), out);
  }

  return out;
}

/** Strips balanced `**...**` delimiters while keeping statistical asterisks and math intact. */
export function stripInlineBold(text: string): string {
  return splitInlineBold(text)
    .map(segment => segment.text)
    .join('');
}

/** Extracts the inner text of every balanced `**...**` scan anchor in reading order. */
export function extractInlineBoldAnchors(text: string): string[] {
  return splitInlineBold(text)
    .filter(segment => segment.bold)
    .map(segment => segment.text);
}
