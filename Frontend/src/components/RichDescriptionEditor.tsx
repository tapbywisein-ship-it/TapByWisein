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
import {
  applyInlineStyleToRange,
  toggleHeadingBlock,
  toggleInlineFormat,
} from '@/lib/richTextDom';

interface RichDescriptionEditorProps {
  value: string;
  onChange: (nextHtml: string) => void;
  placeholder?: string;
  isDark?: boolean;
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

  // Sync external value (initial load or edit-mode prefill) without clobbering user typing.
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    if (value !== lastEmittedRef.current) {
      el.innerHTML = descriptionToEditorHtml(value);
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

    // Preserve exact range whenever editor owns focus (or no saved range exists yet).
    if (document.activeElement === root || !savedRangeRef.current) {
      savedRangeRef.current = range.cloneRange();
    }

    // If selection is non-collapsed at an element boundary (e.g. startContainer is parent <p>
    // with startOffset pointing to <strong>), inspect the selected child node as well.
    let node: Node | null = range.startContainer;
    if (node.nodeType === Node.ELEMENT_NODE && !range.collapsed && node.childNodes[range.startOffset]) {
      const child = node.childNodes[range.startOffset];
      if (child.nodeType === Node.ELEMENT_NODE) {
        node = child;
      }
    }
    if (node.nodeType === Node.TEXT_NODE) {
      node = node.parentNode;
    }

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

    setActiveFormats({ bold, italic, heading, list, fontSize, fontId });
  };

  useEffect(() => {
    const onSelChange = () => readToolbarState();
    document.addEventListener('selectionchange', onSelChange);
    return () => document.removeEventListener('selectionchange', onSelChange);
  }, []);

  const commitEditor = (nextSelection?: Range) => {
    const el = editorRef.current;
    if (!el) return;
    if (nextSelection) {
      const sel = window.getSelection();
      if (sel) {
        sel.removeAllRanges();
        sel.addRange(nextSelection);
      }
      savedRangeRef.current = nextSelection.cloneRange();
    }
    const cleaned = sanitizeRichHtml(el.innerHTML);
    lastEmittedRef.current = cleaned;
    setIsEmpty(!(el.textContent ?? '').replace(/\u200b/g, '').trim() && !el.querySelector('li'));
    onChange(cleaned);
    readToolbarState();
  };

  /**
   * Restores the active selection cleanly before applying any command, ensuring
   * blur -> focus transitions (e.g. from the Font `<select>`) never reset caret to index 0.
   */
  const restoreRange = (): Range | null => {
    const root = editorRef.current;
    if (!root) return null;
    const sel = window.getSelection();
    if (!sel) return null;

    if (
      sel.rangeCount > 0 &&
      root.contains(sel.getRangeAt(0).commonAncestorContainer) &&
      (document.activeElement === root || !savedRangeRef.current)
    ) {
      const live = sel.getRangeAt(0);
      savedRangeRef.current = live.cloneRange();
      return live;
    }

    const saved =
      savedRangeRef.current && root.contains(savedRangeRef.current.commonAncestorContainer)
        ? savedRangeRef.current.cloneRange()
        : null;

    root.focus();

    if (saved) {
      sel.removeAllRanges();
      sel.addRange(saved);
      savedRangeRef.current = saved.cloneRange();
      return saved;
    }

    const fallback = document.createRange();
    fallback.selectNodeContents(root);
    fallback.collapse(false);
    sel.removeAllRanges();
    sel.addRange(fallback);
    savedRangeRef.current = fallback.cloneRange();
    return fallback;
  };

  const handleInline = (tag: 'strong' | 'em') => {
    const root = editorRef.current;
    if (!root) return;
    const range = restoreRange();
    if (!range) return;
    const nextRange = toggleInlineFormat(root, range, tag);
    commitEditor(nextRange);
  };

  const handleHeading = (tag: 'h1' | 'h2') => {
    const root = editorRef.current;
    if (!root) return;
    const range = restoreRange();
    if (!range) return;
    const nextRange = toggleHeadingBlock(root, range, tag);
    commitEditor(nextRange);
  };

  const handleBulletList = () => {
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
        // Fallback below if execCommand throws.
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
    const next = document.createRange();
    next.selectNodeContents(li);
    next.collapse(false);
    commitEditor(next);
  };

  const stepFontSize = (delta: -1 | 1) => {
    const root = editorRef.current;
    if (!root) return;
    const range = restoreRange();
    if (!range) return;

    const current = activeFormats.fontSize;
    let nextIdx = FONT_SIZE_STEPS.findIndex((s) => s >= current);
    if (nextIdx === -1) nextIdx = FONT_SIZE_STEPS.length - 1;

    if (delta > 0) {
      nextIdx = FONT_SIZE_STEPS[nextIdx] > current ? nextIdx : Math.min(FONT_SIZE_STEPS.length - 1, nextIdx + 1);
    } else {
      nextIdx = FONT_SIZE_STEPS[nextIdx] < current ? nextIdx : Math.max(0, nextIdx - 1);
    }
    const nextSize = FONT_SIZE_STEPS[nextIdx];
    const nextRange = applyInlineStyleToRange(root, range, 'fontSize', `${nextSize}px`);
    commitEditor(nextRange);
    setActiveFormats((prev) => ({ ...prev, fontSize: nextSize }));
  };

  const handleFontChange = (fontId: string) => {
    const root = editorRef.current;
    const font = DESCRIPTION_FONTS.find((f) => f.id === fontId);
    if (!root || !font) return;
    const range = restoreRange();
    if (!range) return;

    const nextRange = applyInlineStyleToRange(root, range, 'fontFamily', font.css);
    commitEditor(nextRange);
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
      {/* MS-Word-style WYSIWYG Formatting Toolbar */}
      <div
        className={`flex flex-wrap items-center gap-1.5 pb-2 border-b ${
          isDark ? 'border-white/10' : 'border-neutral-200/80'
        }`}
      >
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            aria-label="Heading 1"
            aria-pressed={activeFormats.heading === 'h1'}
            title="Heading 1"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => handleHeading('h1')}
            className={btnBase(activeFormats.heading === 'h1')}
          >
            <Heading1 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="Heading 2"
            aria-pressed={activeFormats.heading === 'h2'}
            title="Heading 2"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => handleHeading('h2')}
            className={btnBase(activeFormats.heading === 'h2')}
          >
            <Heading2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="Bold"
            aria-pressed={activeFormats.bold}
            title="Bold (Ctrl+B)"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => handleInline('strong')}
            className={`${btnBase(activeFormats.bold)} font-bold`}
          >
            <Bold className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="Italic"
            aria-pressed={activeFormats.italic}
            title="Italic (Ctrl+I)"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => handleInline('em')}
            className={`${btnBase(activeFormats.italic)} italic`}
          >
            <Italic className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="Bullet list"
            aria-pressed={activeFormats.list}
            title="Bullet list"
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleBulletList}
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
          onMouseDown={() => {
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
          onInput={() => commitEditor()}
          onBlur={() => commitEditor()}
          onKeyUp={readToolbarState}
          onMouseUp={readToolbarState}
          onTouchEnd={readToolbarState}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
              e.preventDefault();
              handleInline('strong');
            } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'i') {
              e.preventDefault();
              handleInline('em');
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
