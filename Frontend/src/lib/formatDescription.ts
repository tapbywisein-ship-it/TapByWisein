export interface TextEditResult {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

/**
 * Toggles an inline symmetric delimiter (e.g. `**` for bold, `*` for italic)
 * around the current selection, or inserts a labelled placeholder if empty.
 */
export function applyWrapFormat(
  text: string,
  selStart: number,
  selEnd: number,
  marker: string,
  placeholder: string,
): TextEditResult {
  const safeStart = Math.max(0, Math.min(selStart, text.length));
  const safeEnd = Math.max(safeStart, Math.min(selEnd, text.length));
  const len = marker.length;

  // Case 1: selection already includes surrounding markers (`**word**`)
  const selected = text.slice(safeStart, safeEnd);
  if (
    selected.length >= len * 2 &&
    selected.startsWith(marker) &&
    selected.endsWith(marker)
  ) {
    const unwrapped = selected.slice(len, selected.length - len);
    return {
      value: text.slice(0, safeStart) + unwrapped + text.slice(safeEnd),
      selectionStart: safeStart,
      selectionEnd: safeStart + unwrapped.length,
    };
  }

  // Case 2: markers sit immediately outside the selection (`**[word]**`)
  const before = text.slice(Math.max(0, safeStart - len), safeStart);
  const after = text.slice(safeEnd, safeEnd + len);
  if (before === marker && after === marker) {
    return {
      value: text.slice(0, safeStart - len) + selected + text.slice(safeEnd + len),
      selectionStart: safeStart - len,
      selectionEnd: safeEnd - len,
    };
  }

  // Case 3: wrap selection or insert placeholder
  const inner = selected || placeholder;
  const inserted = `${marker}${inner}${marker}`;
  const value = text.slice(0, safeStart) + inserted + text.slice(safeEnd);
  return {
    value,
    selectionStart: safeStart + len,
    selectionEnd: safeStart + len + inner.length,
  };
}

const HEADING_PREFIX_RE = /^#{1,3}\s+/;
const LIST_PREFIX_RE = /^[-*•]\s+/;

/**
 * Toggles a line-level Markdown prefix (`# `, `## `, `- `) across all lines
 * touched by `[selStart, selEnd]`. Switches cleanly between `# ` and `## `.
 */
export function applyLinePrefix(
  text: string,
  selStart: number,
  selEnd: number,
  prefix: string,
): TextEditResult {
  const safeStart = Math.max(0, Math.min(selStart, text.length));
  const safeEnd = Math.max(safeStart, Math.min(selEnd, text.length));

  const lineStart = text.lastIndexOf('\n', Math.max(0, safeStart - 1)) + 1;
  const nextNewline = text.indexOf('\n', safeEnd);
  const blockEnd = nextNewline === -1 ? text.length : nextNewline;

  const block = text.slice(lineStart, blockEnd);
  const lines = block.split('\n');
  const isHeading = HEADING_PREFIX_RE.test(prefix);

  const allHavePrefix = lines.every((l) => l.startsWith(prefix));
  let firstDelta = 0;

  const updated = lines.map((line, idx) => {
    let nextLine: string;
    if (allHavePrefix) {
      nextLine = line.slice(prefix.length);
    } else if (isHeading && HEADING_PREFIX_RE.test(line)) {
      nextLine = prefix + line.replace(HEADING_PREFIX_RE, '');
    } else if (!isHeading && LIST_PREFIX_RE.test(line)) {
      nextLine = prefix + line.replace(LIST_PREFIX_RE, '');
    } else {
      nextLine = prefix + line;
    }
    if (idx === 0) firstDelta = nextLine.length - line.length;
    return nextLine;
  });

  const nextBlock = updated.join('\n');
  const totalDelta = nextBlock.length - block.length;
  const value = text.slice(0, lineStart) + nextBlock + text.slice(blockEnd);

  return {
    value,
    selectionStart: Math.max(lineStart, safeStart + firstDelta),
    selectionEnd: Math.max(lineStart, safeEnd + totalDelta),
  };
}

/** Strips lightweight Markdown syntax (`#`, `**`, `*`, `- `) for plain-text previews & SEO tags. */
export function stripDescriptionFormatting(text: string): string {
  if (!text) return '';
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^#{1,3}\s+/, '').replace(/^[-*•]\s+/, ''))
    .join('\n')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/\*(.+?)\*/g, '$1');
}
