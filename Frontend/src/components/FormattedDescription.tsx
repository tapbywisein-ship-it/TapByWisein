import type { CSSProperties, ReactNode } from 'react';
import { cn } from '@/lib/utils';
import {
  containsRichHtml,
  normalizeFontFamily,
  normalizeFontSize,
  sanitizeRichHtml,
} from '@/lib/formatDescription';

interface FormattedDescriptionProps {
  text: string | null | undefined;
  className?: string;
}

function domNodeToReact(node: Node, key: string): ReactNode {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return null;

  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();
  const children: ReactNode[] = [];
  el.childNodes.forEach((child, idx) => {
    const rendered = domNodeToReact(child, `${key}-${idx}`);
    if (rendered !== null && rendered !== undefined) children.push(rendered);
  });

  const style: CSSProperties = {};
  const size = normalizeFontSize(el.style?.fontSize);
  const family = normalizeFontFamily(el.style?.fontFamily);
  if (size) style.fontSize = size;
  if (family) style.fontFamily = family;
  const hasStyle = Object.keys(style).length > 0 ? style : undefined;

  switch (tag) {
    case 'br':
      return <br key={key} />;
    case 'b':
    case 'strong':
      return (
        <strong key={key} style={hasStyle} className="font-semibold text-foreground">
          {children}
        </strong>
      );
    case 'i':
    case 'em':
      return (
        <em key={key} style={hasStyle} className="italic">
          {children}
        </em>
      );
    case 'u':
      return (
        <u key={key} style={hasStyle} className="underline underline-offset-2">
          {children}
        </u>
      );
    case 'h1':
      return (
        <h3 key={key} style={hasStyle} className="text-lg font-bold text-foreground pt-2 first:pt-0 break-words">
          {children}
        </h3>
      );
    case 'h2':
      return (
        <h4 key={key} style={hasStyle} className="text-base font-semibold text-foreground pt-1.5 first:pt-0 break-words">
          {children}
        </h4>
      );
    case 'h3':
      return (
        <h5 key={key} style={hasStyle} className="text-sm font-semibold text-foreground pt-1 first:pt-0 break-words">
          {children}
        </h5>
      );
    case 'ul':
      return (
        <ul key={key} style={hasStyle} className="list-disc pl-5 space-y-1 my-1 break-words">
          {children}
        </ul>
      );
    case 'ol':
      return (
        <ol key={key} style={hasStyle} className="list-decimal pl-5 space-y-1 my-1 break-words">
          {children}
        </ol>
      );
    case 'li':
      return (
        <li key={key} style={hasStyle} className="break-words">
          {children}
        </li>
      );
    case 'span':
      return (
        <span key={key} style={hasStyle}>
          {children}
        </span>
      );
    case 'p':
    case 'div':
    default:
      return (
        <p key={key} style={hasStyle} className="whitespace-pre-wrap break-words min-h-[1em]">
          {children}
        </p>
      );
  }
}

function renderInlineMarkdown(line: string, keyPrefix: string): ReactNode[] {
  const tokenRe = /(\*\*\*(.+?)\*\*\*|\*\*(.+?)\*\*|__(.+?)__|\*([^*\n]+?)\*)/g;
  const parts: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRe.exec(line)) !== null) {
    if (match.index > lastIndex) {
      parts.push(line.slice(lastIndex, match.index));
    }
    if (match[2] !== undefined) {
      parts.push(
        <strong key={`${keyPrefix}-bi-${idx}`} className="font-semibold text-foreground">
          <em>{match[2]}</em>
        </strong>,
      );
    } else if (match[3] !== undefined || match[4] !== undefined) {
      parts.push(
        <strong key={`${keyPrefix}-b-${idx}`} className="font-semibold text-foreground">
          {match[3] ?? match[4]}
        </strong>,
      );
    } else if (match[5] !== undefined) {
      parts.push(
        <em key={`${keyPrefix}-i-${idx}`} className="italic">
          {match[5]}
        </em>,
      );
    }
    idx += 1;
    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < line.length) {
    parts.push(line.slice(lastIndex));
  }
  return parts;
}

/**
 * Safely renders event descriptions authored via either the WYSIWYG rich editor
 * (sanitized HTML with headings, bold, italic, lists, sizes, and fonts) or legacy
 * Markdown / plain text — without using `dangerouslySetInnerHTML`.
 */
export function FormattedDescription({ text, className }: FormattedDescriptionProps) {
  if (!text) return null;

  if (containsRichHtml(text) && typeof DOMParser !== 'undefined') {
    const cleanHtml = sanitizeRichHtml(text);
    const parsed = new DOMParser().parseFromString(`<div>${cleanHtml}</div>`, 'text/html');
    const root = parsed.body.firstElementChild;
    const nodes: ReactNode[] = [];
    root?.childNodes.forEach((child, idx) => {
      const rendered = domNodeToReact(child, `rich-${idx}`);
      if (rendered !== null && rendered !== undefined) nodes.push(rendered);
    });
    return (
      <div className={cn('text-sm leading-relaxed space-y-1.5 break-words', className)}>
        {nodes}
      </div>
    );
  }

  const lines = text.split(/\r?\n/);
  const nodes: ReactNode[] = [];
  let listItems: string[] = [];

  const flushList = (keySuffix: number) => {
    if (listItems.length === 0) return;
    nodes.push(
      <ul key={`ul-${keySuffix}`} className="list-disc pl-5 space-y-1 my-1.5 break-words">
        {listItems.map((item, i) => (
          <li key={`li-${keySuffix}-${i}`}>{renderInlineMarkdown(item, `li-${keySuffix}-${i}`)}</li>
        ))}
      </ul>,
    );
    listItems = [];
  };

  lines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();

    if (/^[-*•]\s+/.test(trimmed)) {
      listItems.push(trimmed.replace(/^[-*•]\s+/, ''));
      return;
    }

    flushList(idx);

    if (!trimmed) {
      if (nodes.length > 0) {
        nodes.push(<div key={`sp-${idx}`} className="h-1.5" aria-hidden="true" />);
      }
      return;
    }

    if (trimmed.startsWith('### ')) {
      nodes.push(
        <h5 key={`h5-${idx}`} className="text-sm font-semibold text-foreground pt-2 first:pt-0 break-words">
          {renderInlineMarkdown(trimmed.slice(4), `h5-${idx}`)}
        </h5>,
      );
      return;
    }

    if (trimmed.startsWith('## ')) {
      nodes.push(
        <h4 key={`h4-${idx}`} className="text-base font-semibold text-foreground pt-2.5 first:pt-0 break-words">
          {renderInlineMarkdown(trimmed.slice(3), `h4-${idx}`)}
        </h4>,
      );
      return;
    }

    if (trimmed.startsWith('# ')) {
      nodes.push(
        <h3 key={`h3-${idx}`} className="text-lg font-bold text-foreground pt-3 first:pt-0 break-words">
          {renderInlineMarkdown(trimmed.slice(2), `h3-${idx}`)}
        </h3>,
      );
      return;
    }

    nodes.push(
      <p key={`p-${idx}`} className="whitespace-pre-wrap break-words">
        {renderInlineMarkdown(rawLine, `p-${idx}`)}
      </p>,
    );
  });

  flushList(lines.length);

  return (
    <div className={cn('text-sm leading-relaxed space-y-1.5 break-words', className)}>
      {nodes}
    </div>
  );
}
