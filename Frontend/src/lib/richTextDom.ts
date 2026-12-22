/**
 * MS-Word-style deterministic DOM range helpers for RichDescriptionEditor.
 * Ensures Bold/Italic toggles, font size (+/-), and font family changes affect
 * ONLY the selected range (or text typed after a collapsed caret) without leaking
 * styles to surrounding text.
 */

const INLINE_BOLD_TAGS = new Set(['strong', 'b']);
const INLINE_ITALIC_TAGS = new Set(['em', 'i']);

function tagSetFor(tag: 'strong' | 'em'): Set<string> {
  return tag === 'strong' ? INLINE_BOLD_TAGS : INLINE_ITALIC_TAGS;
}

function getBlockAncestor(node: Node | null, root: HTMLElement): HTMLElement | null {
  let cur: Node | null = node;
  while (cur && cur !== root) {
    if (cur.nodeType === Node.ELEMENT_NODE) {
      const t = (cur as HTMLElement).tagName.toLowerCase();
      if (t === 'h1' || t === 'h2' || t === 'h3' || t === 'p' || t === 'div' || t === 'li') {
        return cur as HTMLElement;
      }
    }
    cur = cur.parentNode;
  }
  return null;
}

function findMatchingAncestor(
  start: Node | null,
  root: HTMLElement,
  predicate: (el: HTMLElement) => boolean,
): HTMLElement | null {
  let cur: Node | null = start;
  while (cur && cur !== root) {
    if (cur.nodeType === Node.ELEMENT_NODE && predicate(cur as HTMLElement)) {
      return cur as HTMLElement;
    }
    cur = cur.parentNode;
  }
  return null;
}

/** Splits `el` around `[range]` (or at a collapsed caret) returning `[beforeEl, afterEl]`. */
function splitElementAtRange(el: HTMLElement, range: Range): {
  before: HTMLElement | null;
  middleFrag: DocumentFragment;
  after: HTMLElement | null;
} {
  const afterRange = document.createRange();
  afterRange.setStart(range.endContainer, range.endOffset);
  afterRange.setEnd(el, el.childNodes.length);
  const afterFrag = afterRange.extractContents();

  const middleFrag = range.collapsed ? document.createDocumentFragment() : range.extractContents();

  const hasBefore = Boolean(el.textContent?.length) || Boolean(el.querySelector('br'));
  let beforeEl: HTMLElement | null = null;
  if (hasBefore) {
    beforeEl = el;
  }

  let afterEl: HTMLElement | null = null;
  const tempCheck = document.createElement('div');
  tempCheck.appendChild(afterFrag.cloneNode(true));
  if (Boolean(tempCheck.textContent?.length) || Boolean(tempCheck.querySelector('br'))) {
    afterEl = el.cloneNode(false) as HTMLElement;
    afterEl.appendChild(afterFrag);
  }

  return { before: beforeEl, middleFrag, after: afterEl };
}

function unwrapTagsInside(root: Node, tags: Set<string>) {
  if (root.nodeType === Node.ELEMENT_NODE) {
    const el = root as HTMLElement;
    const childCopy = Array.from(el.childNodes);
    childCopy.forEach((c) => unwrapTagsInside(c, tags));
    if (tags.has(el.tagName.toLowerCase()) && el.parentNode) {
      const parent = el.parentNode;
      while (el.firstChild) parent.insertBefore(el.firstChild, el);
      parent.removeChild(el);
    }
    return;
  }
  Array.from(root.childNodes).forEach((c) => unwrapTagsInside(c, tags));
}

function cleanNestedSpanStyle(root: Node, prop: 'fontSize' | 'fontFamily') {
  if (root.nodeType === Node.ELEMENT_NODE) {
    const el = root as HTMLElement;
    if (el.tagName.toLowerCase() === 'span') {
      el.style[prop] = '';
    }
  }
  root.childNodes.forEach((c) => cleanNestedSpanStyle(c, prop));
}

export function pruneEmptyInlineNodes(root: HTMLElement) {
  root.querySelectorAll('span, strong, b, em, i').forEach((node) => {
    const el = node as HTMLElement;
    const parent = el.parentNode;
    if (!parent) return;
    const hasContent = Boolean(el.textContent?.length) || Boolean(el.querySelector('br'));
    if (!hasContent) {
      parent.removeChild(el);
      return;
    }
    if (el.tagName.toLowerCase() === 'span' && !el.getAttribute('style')?.trim()) {
      while (el.firstChild) parent.insertBefore(el.firstChild, el);
      parent.removeChild(el);
    }
  });
}

function selectNodesRange(nodes: Node[]): Range {
  const next = document.createRange();
  const valid = nodes.filter((n) => n.isConnected);
  if (valid.length === 1) {
    if (valid[0].nodeType === Node.TEXT_NODE) {
      next.selectNodeContents(valid[0]);
    } else {
      next.selectNodeContents(valid[0]);
    }
  } else if (valid.length > 1) {
    next.setStartBefore(valid[0]);
    next.setEndAfter(valid[valid.length - 1]);
  }
  return next;
}

/**
 * Toggles Bold (`strong`) or Italic (`em`) strictly on `range`:
 * - If selection is inside a matching inline tag, cleanly splits it so ONLY selected
 *   text unbolds/unitalicizes (text before & after keeps its formatting).
 * - If collapsed inside a matching tag, splits out at the caret so subsequent typing
 *   stops being bold/italic without changing existing words.
 */
export function toggleInlineFormat(
  root: HTMLElement,
  range: Range,
  tag: 'strong' | 'em',
): Range {
  const matchSet = tagSetFor(tag);
  const enclosing = findMatchingAncestor(
    range.commonAncestorContainer,
    root,
    (el) => matchSet.has(el.tagName.toLowerCase()),
  );

  // Case 1: Collapsed caret (no selected text)
  if (range.collapsed) {
    if (enclosing && enclosing.parentNode) {
      // Exit bold/italic from the caret onward without altering text before/after.
      const { before, after } = splitElementAtRange(enclosing, range);
      const anchor = document.createTextNode('\u200b');
      const parent = enclosing.parentNode;
      const insertRef = enclosing.nextSibling;

      if (!before) {
        parent.insertBefore(anchor, enclosing);
        parent.removeChild(enclosing);
      } else {
        parent.insertBefore(anchor, insertRef);
      }
      if (after) {
        parent.insertBefore(after, anchor.nextSibling);
      }

      const next = document.createRange();
      next.setStart(anchor, 1);
      next.collapse(true);
      return next;
    }

    // Enter bold/italic for upcoming typed text.
    const wrapper = document.createElement(tag);
    const anchor = document.createTextNode('\u200b');
    wrapper.appendChild(anchor);
    range.insertNode(wrapper);
    const next = document.createRange();
    next.setStart(anchor, 1);
    next.collapse(true);
    return next;
  }

  // Case 2: Non-collapsed selection completely inside an enclosing bold/italic tag -> turn OFF only for selection.
  if (enclosing && enclosing.parentNode) {
    const parent = enclosing.parentNode;
    const { before, middleFrag, after } = splitElementAtRange(enclosing, range);
    unwrapTagsInside(middleFrag, matchSet);

    const middleNodes = Array.from(middleFrag.childNodes);
    const refNode = enclosing.nextSibling;
    if (!before) {
      parent.insertBefore(middleFrag, enclosing);
      if (after) parent.insertBefore(after, enclosing);
      parent.removeChild(enclosing);
    } else {
      parent.insertBefore(middleFrag, refNode);
      if (after) {
        const lastMiddle = middleNodes[middleNodes.length - 1];
        parent.insertBefore(after, lastMiddle ? lastMiddle.nextSibling : refNode);
      }
    }
    pruneEmptyInlineNodes(root);
    return middleNodes.length > 0 ? selectNodesRange(middleNodes) : range;
  }

  // Case 3: Selection wraps outer bold/italic tags (e.g. mixed selection) -> unwrap if all inside are bold/italic, else wrap.
  const frag = range.extractContents();
  const hadMatch = Array.from((() => {
    const box = document.createElement('div');
    box.appendChild(frag.cloneNode(true));
    return box.querySelectorAll(Array.from(matchSet).join(','));
  })()).length > 0;

  // Check if all non-whitespace text in frag was already formatted with `tag`
  const checkBox = document.createElement('div');
  checkBox.appendChild(frag.cloneNode(true));
  const plain = (checkBox.textContent ?? '').replace(/\u200b/g, '').trim();
  let formattedLen = 0;
  if (hadMatch) {
    checkBox.querySelectorAll(Array.from(matchSet).join(',')).forEach((el) => {
      formattedLen += (el.textContent ?? '').replace(/\u200b/g, '').trim().length;
    });
  }

  if (hadMatch && plain.length > 0 && formattedLen >= plain.length) {
    unwrapTagsInside(frag, matchSet);
    const inserted = Array.from(frag.childNodes);
    range.insertNode(frag);
    pruneEmptyInlineNodes(root);
    return inserted.length > 0 ? selectNodesRange(inserted) : range;
  }

  unwrapTagsInside(frag, matchSet);
  const wrapper = document.createElement(tag);
  wrapper.appendChild(frag);
  range.insertNode(wrapper);
  pruneEmptyInlineNodes(root);
  return selectNodesRange([wrapper]);
}

/**
 * Applies a CSS `fontSize` or `fontFamily` property strictly to `range`:
 * - When selection is inside an enclosing `<span>`, splits that span around `range`
 *   so surrounding text preserves its previous font/size untouched.
 * - When collapsed at caret, creates a typing anchor so existing words keep their font.
 */
export function applyInlineStyleToRange(
  root: HTMLElement,
  range: Range,
  prop: 'fontSize' | 'fontFamily',
  cssValue: string,
): Range {
  const enclosingSpan = findMatchingAncestor(
    range.commonAncestorContainer,
    root,
    (el) => el.tagName.toLowerCase() === 'span',
  );

  // Case 1: Collapsed caret -> apply only from caret onward.
  if (range.collapsed) {
    if (enclosingSpan && enclosingSpan.parentNode) {
      const hasContent = Boolean((enclosingSpan.textContent ?? '').replace(/\u200b/g, '').length);
      if (!hasContent) {
        enclosingSpan.style[prop] = cssValue;
        const textNode = enclosingSpan.firstChild ?? document.createTextNode('\u200b');
        if (!enclosingSpan.firstChild) enclosingSpan.appendChild(textNode);
        const next = document.createRange();
        next.setStart(textNode, textNode.textContent?.length ?? 0);
        next.collapse(true);
        return next;
      }

      const { before, after } = splitElementAtRange(enclosingSpan, range);
      const nextAnchorSpan = enclosingSpan.cloneNode(false) as HTMLElement;
      nextAnchorSpan.style[prop] = cssValue;
      const anchor = document.createTextNode('\u200b');
      nextAnchorSpan.appendChild(anchor);

      const parent = enclosingSpan.parentNode;
      const insertRef = enclosingSpan.nextSibling;
      if (!before) {
        parent.insertBefore(nextAnchorSpan, enclosingSpan);
        parent.removeChild(enclosingSpan);
      } else {
        parent.insertBefore(nextAnchorSpan, insertRef);
      }
      if (after) {
        parent.insertBefore(after, nextAnchorSpan.nextSibling);
      }

      const next = document.createRange();
      next.setStart(anchor, 1);
      next.collapse(true);
      return next;
    }

    if (!cssValue) {
      return range;
    }

    const span = document.createElement('span');
    span.style[prop] = cssValue;
    const anchor = document.createTextNode('\u200b');
    span.appendChild(anchor);
    range.insertNode(span);
    const next = document.createRange();
    next.setStart(anchor, 1);
    next.collapse(true);
    return next;
  }

  // Case 2: Non-collapsed selection inside an enclosing <span> -> update in-place if full span, else split so surrounding text keeps original style!
  if (enclosingSpan && enclosingSpan.parentNode) {
    const selectedText = range.toString();
    const spanText = enclosingSpan.textContent ?? '';

    if (selectedText === spanText) {
      enclosingSpan.style[prop] = cssValue;
      enclosingSpan.childNodes.forEach((c) => cleanNestedSpanStyle(c, prop));
      const keepParent = Boolean(enclosingSpan.getAttribute('style')?.trim());
      if (keepParent) {
        return selectNodesRange([enclosingSpan]);
      }
      const children = Array.from(enclosingSpan.childNodes);
      pruneEmptyInlineNodes(root);
      return children.length > 0 ? selectNodesRange(children) : range;
    }

    // Partial selection inside enclosingSpan -> split cleanly into [beforeSpan?, target, afterSpan?]
    const parent = enclosingSpan.parentNode;
    const { before, middleFrag, after } = splitElementAtRange(enclosingSpan, range);
    cleanNestedSpanStyle(middleFrag, prop);

    const middleSpan = enclosingSpan.cloneNode(false) as HTMLElement;
    middleSpan.style[prop] = cssValue;
    const hasRemainingStyle = Boolean(middleSpan.getAttribute('style')?.trim());

    let insertedNodes: Node[];
    const insertPoint = enclosingSpan.nextSibling;

    if (hasRemainingStyle) {
      middleSpan.appendChild(middleFrag);
      insertedNodes = [middleSpan];
      if (!before) {
        parent.insertBefore(middleSpan, enclosingSpan);
        parent.removeChild(enclosingSpan);
      } else {
        parent.insertBefore(middleSpan, insertPoint);
      }
      if (after) parent.insertBefore(after, middleSpan.nextSibling);
    } else {
      insertedNodes = Array.from(middleFrag.childNodes);
      const lastMiddle = insertedNodes[insertedNodes.length - 1];
      if (!before) {
        parent.insertBefore(middleFrag, enclosingSpan);
        parent.removeChild(enclosingSpan);
      } else {
        parent.insertBefore(middleFrag, insertPoint);
      }
      if (after && lastMiddle?.parentNode) {
        lastMiddle.parentNode.insertBefore(after, lastMiddle.nextSibling);
      }
    }

    pruneEmptyInlineNodes(root);
    return insertedNodes.length > 0 ? selectNodesRange(insertedNodes) : range;
  }

  // Case 3: Selection at root/block level (possibly spanning mixed nodes)
  const frag = range.extractContents();
  cleanNestedSpanStyle(frag, prop);

  if (cssValue) {
    const span = document.createElement('span');
    span.style[prop] = cssValue;
    span.appendChild(frag);
    range.insertNode(span);
    pruneEmptyInlineNodes(root);
    return selectNodesRange([span]);
  }

  const inserted = Array.from(frag.childNodes);
  range.insertNode(frag);
  pruneEmptyInlineNodes(root);
  return inserted.length > 0 ? selectNodesRange(inserted) : range;
}

/** Toggles H1 or H2 cleanly on the current block without overwriting unrelated blocks. */
export function toggleHeadingBlock(
  root: HTMLElement,
  range: Range,
  tag: 'h1' | 'h2',
): Range {
  const block = getBlockAncestor(range.startContainer, root);
  const currentTag = block?.tagName.toLowerCase();
  const targetTag = currentTag === tag ? 'p' : tag;

  if (block && block.parentNode && currentTag !== 'li') {
    const replacement = document.createElement(targetTag);
    while (block.firstChild) replacement.appendChild(block.firstChild);
    block.parentNode.replaceChild(replacement, block);
    const next = document.createRange();
    next.selectNodeContents(replacement);
    next.collapse(false);
    return next;
  }

  const replacement = document.createElement(targetTag);
  if (!range.collapsed) {
    replacement.appendChild(range.extractContents());
    range.insertNode(replacement);
  } else {
    while (root.firstChild) replacement.appendChild(root.firstChild);
    root.appendChild(replacement);
  }
  const next = document.createRange();
  next.selectNodeContents(replacement);
  next.collapse(false);
  return next;
}
