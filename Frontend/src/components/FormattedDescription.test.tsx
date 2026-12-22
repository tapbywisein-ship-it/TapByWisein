import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { FormattedDescription } from './FormattedDescription';
import {
  applyWrapFormat,
  applyLinePrefix,
  stripDescriptionFormatting,
} from '@/lib/formatDescription';

describe('formatDescription helpers & FormattedDescription', () => {
  afterEach(() => {
    cleanup();
  });

  it('toggles bold wrapping on selected text and inserts placeholder when empty', () => {
    const wrapped = applyWrapFormat('Join us today', 5, 7, '**', 'bold text');
    expect(wrapped.value).toBe('Join **us** today');

    const unwrapped = applyWrapFormat(wrapped.value, 7, 9, '**', 'bold text');
    expect(unwrapped.value).toBe('Join us today');

    const empty = applyWrapFormat('Hello ', 6, 6, '**', 'bold text');
    expect(empty.value).toBe('Hello **bold text**');
    expect(empty.value.slice(empty.selectionStart, empty.selectionEnd)).toBe('bold text');
  });

  it('toggles heading and bullet prefixes cleanly per line', () => {
    const h1 = applyLinePrefix('Agenda\nDoors open', 2, 2, '# ');
    expect(h1.value).toBe('# Agenda\nDoors open');

    const h2 = applyLinePrefix(h1.value, 2, 2, '## ');
    expect(h2.value).toBe('## Agenda\nDoors open');

    const off = applyLinePrefix(h2.value, 2, 2, '## ');
    expect(off.value).toBe('Agenda\nDoors open');
  });

  it('strips formatting markers for plain-text previews and SEO', () => {
    expect(
      stripDescriptionFormatting('# **Big Title**\n- **First** item with *emphasis*'),
    ).toBe('Big Title\nFirst item with emphasis');
  });

  it('renders headings, bold, italic, and bullet lists without raw markdown', () => {
    const { container } = render(
      <FormattedDescription
        text={'# Event Highlights\n## Schedule\nWelcome **founders** and *builders*!\n- 10:00 AM **Keynote**\n- 11:00 AM Networking'}
      />,
    );

    expect(screen.getByRole('heading', { level: 3, name: 'Event Highlights' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 4, name: 'Schedule' })).toBeTruthy();
    expect(container.querySelector('strong')?.textContent).toBe('founders');
    expect(container.querySelector('em')?.textContent).toBe('builders');
    expect(container.querySelectorAll('ul li')).toHaveLength(2);
  });
});
