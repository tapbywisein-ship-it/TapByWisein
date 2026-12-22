import { useEffect, useRef, useState } from 'react';
import { Bold, Italic, Heading1, Heading2, List, Minus, Plus } from 'lucide-react';
import {
  DEFAULT_FONT_SIZE,
  DESCRIPTION_FONTS,
  FONT_SIZE_STEPS,
  descriptionToEditorHtml,
  normalizeFontFamily,
  normalizeFontSize,
  sanitizeRichHtml,
} from '@/lib/formatDescription';

interface RichDescriptionEditorProps {
  value: string;
  onChange: (nextHtml: string) => void;
  placeholder?: string;
  isDark?: boolean;
}

function getBlockAncestor(node: Node | null, root: HTMLElement): HTMLElement | null {
  let cur: Node | null = node;
  while (cur && cur !== root) {
    if (cur.nodeType === Node.ELEMENT_NODE) {
      const tag = (cur as HTMLElement).tagName.toLowerCase();
      if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'p' || tag === 'div' || tag === 'li') {
        return cur as HTMLElement;
      }
    }
    cur = cur.parentNode;
  }
  return null;
}

function cleanNestedSpanStyle(root: Node, prop: 'fontSize' | 'fontFamily') {
  if (root.nodeType === Node.ELEMENT_NODE) {
    const el = root as HTMLElement;
    if (el.tagName.toLowerCase() === 'span') {
      el.style[prop] = '';
    }
  }
  root.childNodes.forEach((child) => cleanNestedSpanStyle(child, prop));
}

function unwrapEmptySpans(root: HTMLElement) {
  root.querySelectorAll('span').forEach((span) => {
    const parent = span.parentNode;
    if (!parent) return;
    const hasContent = Boolean(span.textContent?.length) || Boolean(span.querySelector('br'));
    if (!hasContent) {
      parent.removeChild(span);
      return;
    }
    if (!span.getAttribute('style')?.trim()) {
      while (span.firstChild) parent.insertBefore(span.firstChild, span);
      parent.removeChild(span);
    }
  });
}

export function RichDescriptionEditor({
  value,
  onChange,
  placeholder = 'Tell attendees what to expect (schedule, prerequisites, networking)...',
  isDark = false,
}: RichDescriptionEditorProps) {
  const editorRef = useRef<HTMLDivElement>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const lastEmittedRef = useRef<string>('');

  const [isEmpty, setIsEmpty] = useState(!value.trim());
  const [activeFormats, setActiveFormats] = useState({
    bold: false,
    italic: false,
    heading: '' as '' | 'h1' | 'h2',
    list: false,
    fontSize: DEFAULT_FONT_SIZE,
    fontId: 'default',
  });

  // Sync external value (initial hydration or edit-mode load from server) without clobbering user typing.
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    if (value !== lastEmittedRef.current) {
      const hydrated = descriptionToEditorHtml(value);
      el.innerHTML = hydrated;
      lastEmittedRef.current = value;
      setIsEmpty(!(el.textContent ?? '').replace(/\u200b/g, '').trim() && !el.querySelector('li'));
    }
  }, [value]);

  const readToolbarState = () => {
    const root = editorRef.current;
    const sel = window.getSelection();
    if (!root || !sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (!root.contains(range.commonAncestorContainer)) return;

    savedRangeRef.current = range.cloneRange();

    let node: Node | null = range.startContainer;
    if (node.nodeType === Node.TEXT_NODE) node = node.parentNode;

    let bold = false;
    let italic = false;
    let heading: '' | 'h1' | 'h2' = '';
    let list = false;
    let fontSize = DEFAULT_FONT_SIZE;
    let foundSize = false;
    let fontId = 'default';
    let foundFont = false;

    let cur: Node | null = node;
    while (cur && cur !== root) {
      if (cur.nodeType === Node.ELEMENT_NODE) {
        const el = cur as HTMLElement;
        const tag = el.tagName.toLowerCase();
        if (tag === 'b' || tag === 'strong') bold = true;
        if (tag === 'i' || tag === 'em') italic = true;
        if ((tag === 'h1' || tag === 'h2') && !heading) {
          heading = tag;
          if (!foundSize) {
            fontSize = tag === 'h1' ? 20 : 16;
            foundSize = true;
          }
        }
        if (tag === 'ul' || tag === 'li') list = true;
        if (!foundSize && el.style?.fontSize) {
          const norm = normalizeFontSize(el.style.fontSize);
          if (norm) {
            fontSize = parseInt(norm, 10);
            foundSize = true;
          }
        }
        if (!foundFont && el.style?.fontFamily) {
          const normFamily = normalizeFontFamily(el.style.fontFamily);
          const matched = DESCRIPTION_FONTS.find((f) => f.css && f.css === normFamily);
          if (matched) {
            fontId = matched.id;
            foundFont = true;
          }
        }
      }
      cur = cur.parentNode;
    }

    if (typeof document.queryCommandState === 'function') {
      try {
        bold = bold || document.queryCommandState('bold');
        italic = italic || document.queryCommandState('italic');
      } catch {
        // Ignore queryCommandState errors on detached nodes in tests.
      }
    }

    setActiveFormats({ bold, italic, heading, list, fontSize, fontId });
  };

  useEffect(() => {
    const onSelChange = () => readToolbarState();
    document.addEventListener('selectionchange', onSelChange);
    return () => document.removeEventListener('selectionchange', onSelChange);
  }, []);

  const commitEditor = () => {
    const el = editorRef.current;
    if (!el) return;
    const cleaned = sanitizeRichHtml(el.innerHTML);
    lastEmittedRef.current = cleaned;
    setIsEmpty(!(el.textContent ?? '').replace(/\u200b/g, '').trim() && !el.querySelector('li'));
    onChange(cleaned);
    readToolbarState();
  };

  const restoreRange = (): Range | null => {
    const root = editorRef.current;
    if (!root) return null;
    root.focus();
    const sel = window.getSelection();
    if (!sel) return null;

    if (sel.rangeCount > 0) {
      const current = sel.getRangeAt(0);
      if (root.contains(current.commonAncestorContainer)) {
        savedRangeRef.current = current.cloneRange();
        return current;
      }
    }

    if (savedRangeRef.current && root.contains(savedRangeRef.current.commonAncestorContainer)) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
      return savedRangeRef.current;
    }

    const fallback = document.createRange();
    fallback.selectNodeContents(root);
    fallback.collapse(false);
    sel.removeAllRanges();
    sel.addRange(fallback);
    savedRangeRef.current = fallback.cloneRange();
    return fallback;
  };

  const toggleInlineTag = (command: 'bold' | 'italic', fallbackTag: 'strong' | 'em') => {
    const root = editorRef.current;
    if (!root) return;
    const range = restoreRange();
    if (!range) return;

    const beforeHtml = root.innerHTML;
    let applied = false;
    if (typeof document.execCommand === 'function') {
      try {
        applied = document.execCommand(command, false);
      } catch {
        applied = false;
      }
    }

    // Fallback when execCommand is unavailable (e.g., jsdom tests) or made no change on a range.
    if ((!applied || root.innerHTML === beforeHtml) && !range.collapsed) {
      const existingAncestor = (() => {
        let cur: Node | null = range.commonAncestorContainer;
        while (cur && cur !== root) {
          if (cur.nodeType === Node.ELEMENT_NODE) {
            const t = (cur as HTMLElement).tagName.toLowerCase();
            if (t === fallbackTag || (fallbackTag === 'strong' && t === 'b') || (fallbackTag === 'em' && t === 'i')) {
              return cur as HTMLElement;
            }
          }
          cur = cur.parentNode;
        }
        return null;
      })();

      if (existingAncestor && existingAncestor.parentNode) {
        const parent = existingAncestor.parentNode;
        while (existingAncestor.firstChild) {
          parent.insertBefore(existingAncestor.firstChild, existingAncestor);
        }
        parent.removeChild(existingAncestor);
      } else {
        const wrapper = document.createElement(fallbackTag);
        wrapper.appendChild(range.extractContents());
        range.insertNode(wrapper);
        const sel = window.getSelection();
        if (sel) {
          const nextRange = document.createRange();
          nextRange.selectNodeContents(wrapper);
          sel.removeAllRanges();
          sel.addRange(nextRange);
          savedRangeRef.current = nextRange.cloneRange();
        }
      }
    }

    commitEditor();
  };

  const toggleHeading = (tag: 'h1' | 'h2') => {
    const root = editorRef.current;
    if (!root) return;
    const range = restoreRange();
    if (!range) return;

    const block = getBlockAncestor(range.startContainer, root);
    const currentTag = block?.tagName.toLowerCase();
    const targetTag = currentTag === tag ? 'p' : tag;

    if (block && block.parentNode && currentTag !== 'li') {
      const replacement = document.createElement(targetTag);
      while (block.firstChild) replacement.appendChild(block.firstChild);
      block.parentNode.replaceChild(replacement, block);
      const sel = window.getSelection();
      if (sel) {
        const r = document.createRange();
        r.selectNodeContents(replacement);
        r.collapse(false);
        sel.removeAllRanges();
        sel.addRange(r);
        savedRangeRef.current = r.cloneRange();
      }
    } else if (typeof document.execCommand === 'function') {
      try {
        document.execCommand('formatBlock', false, targetTag);
      } catch {
        // Wrap loose text into heading block cleanly.
        const replacement = document.createElement(targetTag);
        if (!range.collapsed) {
          replacement.appendChild(range.extractContents());
          range.insertNode(replacement);
        } else {
          replacement.innerHTML = '<br>';
          root.appendChild(replacement);
        }
      }
    } else {
      const replacement = document.createElement(targetTag);
      if (!range.collapsed) {
        replacement.appendChild(range.extractContents());
        range.insertNode(replacement);
      } else {
        while (root.firstChild) replacement.appendChild(root.firstChild);
        root.appendChild(replacement);
      }
    }

    commitEditor();
  };

  const toggleBulletList = () => {
    const root = editorRef.current;
    if (!root) return;
    const range = restoreRange();
    if (!range) return;

    if (typeof document.execCommand === 'function') {
      try {
        document.execCommand('insertUnorderedList', false);
        commitEditor();
        return;
      } catch {
        // Fall through to manual list toggle.
      }
    }

    const ul = document.createElement('ul');
    const li = document.createElement('li');
    if (!range.collapsed) {
      li.appendChild(range.extractContents());
      ul.appendChild(li);
      range.insertNode(ul);
    } else {
      li.textContent = '\u200b';
      ul.appendChild(li);
      root.appendChild(ul);
    }
    commitEditor();
  };

  const applySpanStyle = (prop: 'fontSize' | 'fontFamily', cssValue: string) => {
    const root = editorRef.current;
    if (!root) return;
    const range = restoreRange();
    if (!range) return;

    if (range.collapsed) {
      // If caret sits inside an existing styled span, update it directly.
      let cur: Node | null = range.startContainer;
      while (cur && cur !== root) {
        if (cur.nodeType === Node.ELEMENT_NODE && (cur as HTMLElement).tagName.toLowerCase() === 'span') {
          (cur as HTMLElement).style[prop] = cssValue;
          unwrapEmptySpans(root);
          commitEditor();
          return;
        }
        cur = cur.parentNode;
      }
      // Otherwise create an inline typing span with zero-width anchor so next typed chars inherit style.
      const span = document.createElement('span');
      if (cssValue) span.style[prop] = cssValue;
      const textNode = document.createTextNode('\u200b');
      span.appendChild(textNode);
      range.insertNode(span);
      const sel = window.getSelection();
      if (sel) {
        const nextRange = document.createRange();
        nextRange.setStart(textNode, 1);
        nextRange.collapse(true);
        sel.removeAllRanges();
        sel.addRange(nextRange);
        savedRangeRef.current = nextRange.cloneRange();
      }
      commitEditor();
      return;
    }

    // If selection already covers the full contents of an enclosing <span>, update it in-place
    // so repeated + / - or font clicks never wrap <span> inside another <span>.
    let ancestorSpan: HTMLElement | null = null;
    let cur: Node | null = range.commonAncestorContainer;
    while (cur && cur !== root) {
      if (
        cur.nodeType === Node.ELEMENT_NODE &&
        (cur as HTMLElement).tagName.toLowerCase() === 'span' &&
        (cur.textContent ?? '') === range.toString()
      ) {
        ancestorSpan = cur as HTMLElement;
        break;
      }
      cur = cur.parentNode;
    }

    if (ancestorSpan) {
      ancestorSpan.style[prop] = cssValue;
      ancestorSpan.childNodes.forEach((child) => cleanNestedSpanStyle(child, prop));
      unwrapEmptySpans(root);
      const sel = window.getSelection();
      if (sel && root.contains(ancestorSpan)) {
        const nextRange = document.createRange();
        nextRange.selectNodeContents(ancestorSpan);
        sel.removeAllRanges();
        sel.addRange(nextRange);
        savedRangeRef.current = nextRange.cloneRange();
      }
      commitEditor();
      return;
    }

    const frag = range.extractContents();
    cleanNestedSpanStyle(frag, prop);

    let insertedNode: Node = frag;
    if (cssValue) {
      const span = document.createElement('span');
      span.style[prop] = cssValue;
      span.appendChild(frag);
      insertedNode = span;
      range.insertNode(span);
    } else {
      range.insertNode(frag);
    }

    unwrapEmptySpans(root);

    const sel = window.getSelection();
    if (sel && insertedNode instanceof HTMLElement && root.contains(insertedNode)) {
      const nextRange = document.createRange();
      nextRange.selectNodeContents(insertedNode);
      sel.removeAllRanges();
      sel.addRange(nextRange);
      savedRangeRef.current = nextRange.cloneRange();
    }

    commitEditor();
  };

  const stepFontSize = (delta: -1 | 1) => {
    const current = activeFormats.fontSize;
    let nextIdx = FONT_SIZE_STEPS.findIndex((s) => s >= current);
    if (nextIdx === -1) nextIdx = FONT_SIZE_STEPS.length - 1;

    if (delta > 0) {
      nextIdx = FONT_SIZE_STEPS[nextIdx] > current ? nextIdx : Math.min(FONT_SIZE_STEPS.length - 1, nextIdx + 1);
    } else {
      nextIdx = FONT_SIZE_STEPS[nextIdx] < current ? nextIdx : Math.max(0, nextIdx - 1);
    }
    const nextSize = FONT_SIZE_STEPS[nextIdx];
    applySpanStyle('fontSize', `${nextSize}px`);
    setActiveFormats((prev) => ({ ...prev, fontSize: nextSize }));
  };

  const handleFontChange = (fontId: string) => {
    const font = DESCRIPTION_FONTS.find((f) => f.id === fontId);
    if (!font) return;
    applySpanStyle('fontFamily', font.css);
    setActiveFormats((prev) => ({ ...prev, fontId: font.id }));
  };

  const btnBase = (active: boolean) =>
    `h-7 min-w-[28px] px-2 inline-flex items-center justify-center rounded-md text-xs transition-colors ${
      active
        ? 'bg-primary text-primary-foreground shadow-sm'
        : isDark
          ? 'text-neutral-200 hover:bg-white/10 bg-white/5'
          : 'text-neutral-700 hover:bg-neutral-200/70 bg-neutral-100'
    }`;

  return (
    <div className="mt-3 space-y-2 min-w-0">
      {/* Compact WYSIWYG Formatting Toolbar */}
      <div
        className={`flex flex-wrap items-center gap-1.5 pb-2 border-b ${
          isDark ? 'border-white/10' : 'border-neutral-200/80'
        }`}
      >
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            aria-label="Heading 1"
            title="Heading 1"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => toggleHeading('h1')}
            className={btnBase(activeFormats.heading === 'h1')}
          >
            <Heading1 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="Heading 2"
            title="Heading 2"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => toggleHeading('h2')}
            className={btnBase(activeFormats.heading === 'h2')}
          >
            <Heading2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="Bold"
            title="Bold (Ctrl+B)"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => toggleInlineTag('bold', 'strong')}
            className={`${btnBase(activeFormats.bold)} font-bold`}
          >
            <Bold className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="Italic"
            title="Italic (Ctrl+I)"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => toggleInlineTag('italic', 'em')}
            className={`${btnBase(activeFormats.italic)} italic`}
          >
            <Italic className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="Bullet list"
            title="Bullet list"
            onMouseDown={(e) => e.preventDefault()}
            onClick={toggleBulletList}
            className={btnBase(activeFormats.list)}
          >
            <List className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Font size stepper (- / +) */}
        <div
          className={`inline-flex items-center rounded-md overflow-hidden border ${
            isDark ? 'border-white/10 bg-white/5' : 'border-neutral-200 bg-neutral-100'
          }`}
        >
          <button
            type="button"
            aria-label="Decrease font size"
            title="Decrease selected text size"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => stepFontSize(-1)}
            disabled={activeFormats.fontSize <= FONT_SIZE_STEPS[0]}
            className={`h-7 px-1.5 inline-flex items-center justify-center transition-colors disabled:opacity-35 ${
              isDark ? 'text-neutral-200 hover:bg-white/10' : 'text-neutral-700 hover:bg-neutral-200/80'
            }`}
          >
            <Minus className="w-3 h-3" />
          </button>
          <span
            aria-label="Current font size"
            className={`px-1.5 text-[11px] font-medium tabular-nums select-none ${
              isDark ? 'text-neutral-300' : 'text-neutral-700'
            }`}
          >
            {activeFormats.fontSize}
          </span>
          <button
            type="button"
            aria-label="Increase font size"
            title="Increase selected text size"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => stepFontSize(1)}
            disabled={activeFormats.fontSize >= FONT_SIZE_STEPS[FONT_SIZE_STEPS.length - 1]}
            className={`h-7 px-1.5 inline-flex items-center justify-center transition-colors disabled:opacity-35 ${
              isDark ? 'text-neutral-200 hover:bg-white/10' : 'text-neutral-700 hover:bg-neutral-200/80'
            }`}
          >
            <Plus className="w-3 h-3" />
          </button>
        </div>

        {/* Font family selector */}
        <select
          aria-label="Font family"
          title="Change font of selected text"
          value={activeFormats.fontId}
          onFocus={() => {
            const root = editorRef.current;
            const sel = window.getSelection();
            if (root && sel && sel.rangeCount > 0 && root.contains(sel.getRangeAt(0).commonAncestorContainer)) {
              savedRangeRef.current = sel.getRangeAt(0).cloneRange();
            }
          }}
          onChange={(e) => handleFontChange(e.target.value)}
          className={`h-7 max-w-[130px] px-2 rounded-md text-xs font-medium focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer ${
            isDark
              ? 'bg-white/5 border border-white/10 text-neutral-200'
              : 'bg-neutral-100 border border-neutral-200 text-neutral-700'
          }`}
        >
          {DESCRIPTION_FONTS.map((f) => (
            <option key={f.id} value={f.id} className="bg-background text-foreground">
              {f.label}
            </option>
          ))}
        </select>
      </div>

      {/* Live WYSIWYG Editor Surface */}
      <div className="relative min-w-0">
        {isEmpty && (
          <div
            aria-hidden="true"
            className={`pointer-events-none select-none absolute left-3 top-2.5 right-3 text-base sm:text-xs leading-relaxed ${
              isDark ? 'text-neutral-500' : 'text-neutral-400'
            }`}
          >
            {placeholder}
          </div>
        )}
        <div
          ref={editorRef}
          role="textbox"
          aria-label="Event description"
          aria-multiline="true"
          data-placeholder={placeholder}
          contentEditable
          suppressContentEditableWarning
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="sentences"
          onInput={commitEditor}
          onBlur={commitEditor}
          onKeyUp={readToolbarState}
          onMouseUp={readToolbarState}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
              e.preventDefault();
              toggleInlineTag('bold', 'strong');
            } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'i') {
              e.preventDefault();
              toggleInlineTag('italic', 'em');
            }
          }}
          className={`w-full px-3 py-2.5 text-base sm:text-sm font-normal leading-relaxed rounded-lg focus:outline-none focus:ring-1 focus:ring-primary/50 min-h-[112px] overflow-hidden break-words [&_h1]:text-lg [&_h1]:font-bold [&_h1]:leading-snug [&_h1]:my-1 [&_h2]:text-base [&_h2]:font-semibold [&_h2]:leading-snug [&_h2]:my-1 [&_b]:font-bold [&_strong]:font-bold [&_i]:italic [&_em]:italic [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:my-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:my-1 [&_p]:my-0.5 ${
            isDark
              ? 'bg-zinc-900/90 border border-white/15 text-neutral-200'
              : 'bg-white border border-neutral-200 text-neutral-900'
          }`}
        />
      </div>
    </div>
  );
}
