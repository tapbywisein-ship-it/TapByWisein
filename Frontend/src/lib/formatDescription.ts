export interface FontOption {
  id: string;
  label: string;
  css: string;
}

export const DESCRIPTION_FONTS: FontOption[] = [
  { id: 'default', label: 'Default', css: '' },
  { id: 'manrope', label: 'Manrope', css: "'Manrope Variable', Manrope, sans-serif" },
  { id: 'serif', label: 'Editorial Serif', css: "'Instrument Serif', Georgia, serif" },
  { id: 'georgia', label: 'Classic Serif', css: "Georgia, 'Times New Roman', serif" },
  { id: 'sora', label: 'Modern', css: "'Sora', sans-serif" },
  { id: 'mono', label: 'Mono', css: 'ui-monospace, SFMono-Regular, Menlo, monospace' },
];

export const FONT_SIZE_STEPS = [12, 14, 16, 18, 20, 24, 28, 32] as const;

export const DEFAULT_FONT_SIZE = 14;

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

  const selected = text.slice(safeStart, safeEnd);
  if (selected.length >= len * 2 && selected.startsWith(marker) && selected.endsWith(marker)) {
    const unwrapped = selected.slice(len, selected.length - len);
    return {
      value: text.slice(0, safeStart) + unwrapped + text.slice(safeEnd),
      selectionStart: safeStart,
      selectionEnd: safeStart + unwrapped.length,
    };
  }

  const before = text.slice(Math.max(0, safeStart - len), safeStart);
  const after = text.slice(safeEnd, safeEnd + len);
  if (before === marker && after === marker) {
    return {
      value: text.slice(0, safeStart - len) + selected + text.slice(safeEnd + len),
      selectionStart: safeStart - len,
      selectionEnd: safeEnd - len,
    };
  }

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

const RICH_HTML_TAG_RE = /<(b|strong|i|em|u|h1|h2|h3|p|div|br|ul|ol|li|span|font)(\s|>|\/)/i;

/** Returns true if a stored event description contains rich-text HTML markup. */
export function containsRichHtml(text: string | null | undefined): boolean {
  if (!text) return false;
  return RICH_HTML_TAG_RE.test(text);
}

/** Clamps and normalizes any CSS font-size to allowed `12px..32px` integer px, or empty. */
export function normalizeFontSize(raw: string | undefined | null): string {
  if (!raw) return '';
  const match = raw.match(/^(\d+(?:\.\d+)?)px$/i);
  if (!match) return '';
  const n = Math.round(Number(match[1]));
  if (!Number.isFinite(n)) return '';
  return `${Math.max(12, Math.min(32, n))}px`;
}

/** Matches a CSS font-family value against our whitelisted DESCRIPTION_FONTS. */
export function normalizeFontFamily(raw: string | undefined | null): string {
  if (!raw) return '';
  const lower = raw.toLowerCase();
  for (const f of DESCRIPTION_FONTS) {
    if (!f.css) continue;
    const primaryToken = f.css.split(',')[0].replace(/['"]/g, '').trim().toLowerCase();
    if (lower.includes(primaryToken) || lower === f.id) {
      return f.css;
    }
  }
  return '';
}

const ALLOWED_TAGS = new Set([
  'b',
  'strong',
  'i',
  'em',
  'u',
  'h1',
  'h2',
  'h3',
  'p',
  'div',
  'br',
  'ul',
  'ol',
  'li',
  'span',
]);

const LEGACY_FONT_SIZE_MAP: Record<string, string> = {
  '1': '12px',
  '2': '14px',
  '3': '16px',
  '4': '18px',
  '5': '24px',
  '6': '28px',
  '7': '32px',
};

function sanitizeDomNode(node: Node, outDoc: Document): Node | null {
  if (node.nodeType === Node.TEXT_NODE) {
    return outDoc.createTextNode((node.textContent ?? '').replace(/\u200b/g, ''));
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return null;

  const el = node as HTMLElement;
  let tag = el.tagName.toLowerCase();

  // Drop dangerous container tags completely (including contents).
  if (tag === 'script' || tag === 'style' || tag === 'iframe' || tag === 'object' || tag === 'embed' || tag === 'svg') {
    return null;
  }

  // Convert legacy <font> from execCommand into clean <span>.
  let mappedFontSize = '';
  let mappedFontFamily = '';
  if (tag === 'font') {
    tag = 'span';
    const legacySize = el.getAttribute('size');
    if (legacySize && LEGACY_FONT_SIZE_MAP[legacySize]) {
      mappedFontSize = LEGACY_FONT_SIZE_MAP[legacySize];
    }
    mappedFontFamily = normalizeFontFamily(el.getAttribute('face'));
  }

  // Unknown safe inline/container tags unwrap their sanitized children.
  if (!ALLOWED_TAGS.has(tag)) {
    const frag = outDoc.createDocumentFragment();
    el.childNodes.forEach((child) => {
      const cleanChild = sanitizeDomNode(child, outDoc);
      if (cleanChild) frag.appendChild(cleanChild);
    });
    return frag;
  }

  const cleanEl = outDoc.createElement(tag);
  const safeSize = normalizeFontSize(el.style?.fontSize) || mappedFontSize;
  const safeFamily = normalizeFontFamily(el.style?.fontFamily) || mappedFontFamily;

  if (safeSize) cleanEl.style.fontSize = safeSize;
  if (safeFamily) cleanEl.style.fontFamily = safeFamily;

  if (tag !== 'br') {
    el.childNodes.forEach((child) => {
      const cleanChild = sanitizeDomNode(child, outDoc);
      if (cleanChild) cleanEl.appendChild(cleanChild);
    });
  }

  return cleanEl;
}

/**
 * Sanitizes rich-text HTML produced by the description editor, stripping any
 * unsafe tags/attributes and preserving only allowed structural & font styles.
 */
export function sanitizeRichHtml(rawHtml: string): string {
  if (!rawHtml) return '';
  if (typeof DOMParser === 'undefined') {
    return rawHtml.replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '').trim();
  }

  const parser = new DOMParser();
  const parsed = parser.parseFromString(`<div>${rawHtml}</div>`, 'text/html');
  const sourceRoot = parsed.body.firstElementChild;
  if (!sourceRoot) return '';

  const outDoc = document.implementation.createHTMLDocument('');
  const outRoot = outDoc.createElement('div');
  sourceRoot.childNodes.forEach((child) => {
    const clean = sanitizeDomNode(child, outDoc);
    if (clean) outRoot.appendChild(clean);
  });

  const plainText = (outRoot.textContent ?? '').replace(/\u200b/g, '').trim();
  if (!plainText && !outRoot.querySelector('li')) {
    return '';
  }

  return outRoot.innerHTML.trim();
}

/** Converts plain text (including newlines) into safe HTML for hydrating the WYSIWYG editor. */
export function descriptionToEditorHtml(text: string): string {
  if (!text) return '';
  if (containsRichHtml(text)) {
    return sanitizeRichHtml(text);
  }
  const escaped = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return escaped
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('## ')) return `<h2>${trimmed.slice(3)}</h2>`;
      if (trimmed.startsWith('# ')) return `<h1>${trimmed.slice(2)}</h1>`;
      return trimmed ? `<p>${trimmed}</p>` : '<p><br></p>';
    })
    .join('');
}

/** Strips HTML markup or Markdown formatting markers for plain-text previews, SEO, and calendars. */
export function stripDescriptionFormatting(text: string): string {
  if (!text) return '';
  if (containsRichHtml(text)) {
    const withBreaks = text
      .replace(/<\/(p|div|h1|h2|h3|li)>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<li[^>]*>/gi, '')
      .replace(/<[^>]+>/g, '');
    return withBreaks
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'")
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^#{1,3}\s+/, '').replace(/^[-*•]\s+/, ''))
    .join('\n')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/\*(.+?)\*/g, '$1');
}
