import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface FormattedDescriptionProps {
  text: string | null | undefined;
  className?: string;
}

/**
 * Tokenizes `***bold italic***`, `**bold**`, `__bold__`, and `*italic*`
 * safely into React elements without `dangerouslySetInnerHTML`.
 */
function renderInline(line: string, keyPrefix: string): ReactNode[] {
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
 * Renders event descriptions authored with plain text or lightweight formatting
 * (`# Heading`, `## Subheading`, `**bold**`, `*italic*`, `- bullet list`).
 */
export function FormattedDescription({ text, className }: FormattedDescriptionProps) {
  if (!text) return null;

  const lines = text.split(/\r?\n/);
  const nodes: ReactNode[] = [];
  let listItems: string[] = [];

  const flushList = (keySuffix: number) => {
    if (listItems.length === 0) return;
    nodes.push(
      <ul key={`ul-${keySuffix}`} className="list-disc pl-5 space-y-1 my-1.5 break-words">
        {listItems.map((item, i) => (
          <li key={`li-${keySuffix}-${i}`}>{renderInline(item, `li-${keySuffix}-${i}`)}</li>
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
      // Preserve intentional blank lines cleanly without compounding spacing.
      if (nodes.length > 0) {
        nodes.push(<div key={`sp-${idx}`} className="h-1.5" aria-hidden="true" />);
      }
      return;
    }

    if (trimmed.startsWith('### ')) {
      nodes.push(
        <h5 key={`h5-${idx}`} className="text-sm font-semibold text-foreground pt-2 first:pt-0 break-words">
          {renderInline(trimmed.slice(4), `h5-${idx}`)}
        </h5>,
      );
      return;
    }

    if (trimmed.startsWith('## ')) {
      nodes.push(
        <h4 key={`h4-${idx}`} className="text-base font-semibold text-foreground pt-2.5 first:pt-0 break-words">
          {renderInline(trimmed.slice(3), `h4-${idx}`)}
        </h4>,
      );
      return;
    }

    if (trimmed.startsWith('# ')) {
      nodes.push(
        <h3 key={`h3-${idx}`} className="text-lg font-bold text-foreground pt-3 first:pt-0 break-words">
          {renderInline(trimmed.slice(2), `h3-${idx}`)}
        </h3>,
      );
      return;
    }

    nodes.push(
      <p key={`p-${idx}`} className="whitespace-pre-wrap break-words">
        {renderInline(rawLine, `p-${idx}`)}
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
