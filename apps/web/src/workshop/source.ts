/** A contiguous run of source text, optionally highlighted as a parameter. */
export interface SourceSegment {
  readonly text: string;
  readonly highlighted: boolean;
}

export interface SourceLine {
  readonly number: number;
  readonly segments: readonly SourceSegment[];
}

export interface SourcePreview {
  readonly lines: readonly SourceLine[];
  readonly highlightCount: number;
}

interface Range {
  readonly start: number;
  readonly end: number;
}

/**
 * Locate parameter identifiers in Rust source (word-boundary matches outside
 * line comments). Quoted string defaults are highlighted only when they match a
 * configured default value.
 */
function findRanges(source: string, terms: readonly string[]): Range[] {
  const unique = [...new Set(terms.map((term) => term.trim()).filter((term) => term.length > 0))];
  if (unique.length === 0) return [];
  const ranges: Range[] = [];
  const lines = source.split('\n');
  let offset = 0;
  for (const line of lines) {
    const commentIndex = line.indexOf('//');
    const codePart = commentIndex >= 0 ? line.slice(0, commentIndex) : line;
    for (const term of unique) {
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(term)) {
        const pattern = new RegExp(`\\b${term}\\b`, 'g');
        for (const match of codePart.matchAll(pattern)) {
          const start = offset + (match.index ?? 0);
          ranges.push({ start, end: start + term.length });
        }
      } else {
        const pattern = new RegExp(`"${term.replace(/["\\]/g, '\\$&')}"`, 'g');
        for (const match of codePart.matchAll(pattern)) {
          const start = offset + (match.index ?? 0);
          ranges.push({ start, end: start + match[0].length });
        }
      }
    }
    offset += line.length + 1;
  }
  ranges.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: Range[] = [];
  for (const range of ranges) {
    const last = merged[merged.length - 1];
    if (last && range.start < last.end) {
      if (range.end > last.end) merged[merged.length - 1] = { start: last.start, end: range.end };
    } else {
      merged.push(range);
    }
  }
  return merged;
}

/** Produce line-numbered source segments with parameter identifiers highlighted. */
export function buildSourcePreview(source: string, terms: readonly string[]): SourcePreview {
  const ranges = findRanges(source, terms);
  const lines: SourceLine[] = [];
  let lineNumber = 1;
  let lineStart = 0;
  let rangeIndex = 0;
  while (lineStart <= source.length) {
    let lineEnd = source.indexOf('\n', lineStart);
    if (lineEnd < 0) lineEnd = source.length;
    const segments: SourceSegment[] = [];
    let cursor = lineStart;
    while (rangeIndex < ranges.length && (ranges[rangeIndex]?.end ?? 0) <= lineStart) {
      rangeIndex += 1;
    }
    let localIndex = rangeIndex;
    while (localIndex < ranges.length) {
      const range = ranges[localIndex];
      if (!range || range.start >= lineEnd) break;
      if (range.start > cursor) {
        segments.push({ text: source.slice(cursor, range.start), highlighted: false });
      }
      const clippedStart = Math.max(range.start, lineStart);
      const clippedEnd = Math.min(range.end, lineEnd);
      if (clippedEnd > clippedStart) {
        segments.push({ text: source.slice(clippedStart, clippedEnd), highlighted: true });
        cursor = clippedEnd;
      }
      if (range.end <= lineEnd) localIndex += 1;
      else break;
    }
    if (cursor < lineEnd) {
      segments.push({ text: source.slice(cursor, lineEnd), highlighted: false });
    }
    lines.push({ number: lineNumber, segments });
    if (lineEnd === source.length) break;
    lineStart = lineEnd + 1;
    lineNumber += 1;
  }
  return { lines, highlightCount: ranges.length };
}

/** Collect highlight terms for a template schema and its selected function. */
export function sourceHighlightTerms(
  fieldNames: readonly string[],
  defaults: readonly (string | boolean)[],
): string[] {
  const terms: string[] = [...fieldNames];
  for (const value of defaults) {
    if (typeof value === 'string' && value.length > 0) terms.push(value);
  }
  return terms;
}
