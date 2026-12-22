import { describe, it, expect, afterEach } from 'vitest';
import {
  applyInlineStyleToRange,
  toggleInlineFormat,
} from './richTextDom';

describe('richTextDom (MS-Word-style selective formatting)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('toggles Bold ON and cleanly OFF for selected text without getting stuck bold', () => {
    const root = document.createElement('div');
    root.innerHTML = '<p>Schedule highlights</p>';
    document.body.appendChild(root);

    const textNode = root.querySelector('p')!.firstChild!;
    const range = document.createRange();
    range.setStart(textNode, 9);
    range.setEnd(textNode, 19);

    const boldedRange = toggleInlineFormat(root, range, 'strong');
    expect(root.querySelector('strong')?.textContent).toBe('highlights');
    expect(root.textContent).toBe('Schedule highlights');

    // Toggle Bold OFF on the same selected range
    toggleInlineFormat(root, boldedRange, 'strong');
    expect(root.querySelector('strong')).toBeNull();
    expect(root.textContent).toBe('Schedule highlights');
  });

  it('unbolds ONLY the middle sub-selection inside an already bold span', () => {
    const root = document.createElement('div');
    root.innerHTML = '<p><strong>hello world</strong></p>';
    document.body.appendChild(root);

    const textNode = root.querySelector('strong')!.firstChild!;
    const range = document.createRange();
    range.setStart(textNode, 6);
    range.setEnd(textNode, 9); // "wor"

    toggleInlineFormat(root, range, 'strong');
    const strongs = Array.from(root.querySelectorAll('strong')).map((s) => s.textContent);
    expect(strongs).toEqual(['hello ', 'ld']);
    expect(root.textContent).toBe('hello world');
  });

  it('exits Bold at a collapsed caret so subsequent typing is normal weight', () => {
    const root = document.createElement('div');
    root.innerHTML = '<p><strong>Hello</strong></p>';
    document.body.appendChild(root);

    const strongText = root.querySelector('strong')!.firstChild!;
    const caret = document.createRange();
    caret.setStart(strongText, 5);
    caret.collapse(true);

    const nextCaret = toggleInlineFormat(root, caret, 'strong');
    expect(root.querySelector('strong')?.textContent).toBe('Hello');
    // Caret anchor sits outside <strong>
    expect(nextCaret.startContainer.parentElement?.tagName.toLowerCase()).toBe('p');
  });

  it('applies Font Family and Font Size strictly to selected text, leaving surrounding text untouched', () => {
    const root = document.createElement('div');
    root.innerHTML = '<p>Hello World</p>';
    document.body.appendChild(root);

    const textNode = root.querySelector('p')!.firstChild!;
    const range = document.createRange();
    range.setStart(textNode, 6);
    range.setEnd(textNode, 11); // "World"

    const styledRange = applyInlineStyleToRange(root, range, 'fontFamily', "Georgia, 'Times New Roman', serif");
    expect(root.querySelectorAll('span')).toHaveLength(1);
    expect(root.querySelector('span')?.textContent).toBe('World');
    expect(root.querySelector('p')?.firstChild?.textContent).toBe('Hello ');

    // Split Georgia span when changing ONLY "Wo" to Default ('')
    const georgiaText = styledRange.startContainer.nodeType === Node.ELEMENT_NODE
      ? styledRange.startContainer.firstChild!
      : styledRange.startContainer;
    const subRange = document.createRange();
    subRange.setStart(georgiaText, 0);
    subRange.setEnd(georgiaText, 2); // "Wo"

    applyInlineStyleToRange(root, subRange, 'fontFamily', '');
    const remainingSpans = Array.from(root.querySelectorAll('span'));
    expect(remainingSpans).toHaveLength(1);
    expect(remainingSpans[0].textContent).toBe('rld');
    expect(remainingSpans[0].style.fontFamily).toContain('Georgia');
    expect(root.textContent).toBe('Hello World');
  });

  it('switches Font at a collapsed caret without changing previously typed words', () => {
    const root = document.createElement('div');
    root.innerHTML = '<p><span style="font-family: Georgia, serif">Hello</span></p>';
    document.body.appendChild(root);

    const textNode = root.querySelector('span')!.firstChild!;
    const caret = document.createRange();
    caret.setStart(textNode, 5);
    caret.collapse(true);

    const nextCaret = applyInlineStyleToRange(root, caret, 'fontFamily', 'ui-monospace, monospace');
    const spans = Array.from(root.querySelectorAll('span'));
    expect(spans).toHaveLength(2);
    expect(spans[0].textContent).toBe('Hello');
    expect(spans[0].style.fontFamily).toContain('Georgia');
    expect(nextCaret.startContainer.parentElement?.style.fontFamily).toContain('monospace');
  });
});
