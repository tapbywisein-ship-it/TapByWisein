import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { FormattedDescription } from './FormattedDescription';
import {
  sanitizeRichHtml,
  stripDescriptionFormatting,
} from '@/lib/formatDescription';

describe('formatDescription helpers & FormattedDescription', () => {
  afterEach(() => {
    cleanup();
  });

  it('sanitizes rich HTML cleanly while keeping allowed headings, bold, size, and font', () => {
    const dirty =
      '<h1>Welcome</h1><p>Meet <strong onclick="alert(1)">founders</strong> <span style="font-size: 20px; font-family: \'Instrument Serif\', Georgia, serif">live</span></p><script>evil()</script>';
    const clean = sanitizeRichHtml(dirty);

    expect(clean).not.toContain('<script');
    expect(clean).not.toContain('onclick');
    expect(clean).toContain('<h1>Welcome</h1>');
    expect(clean).toContain('<strong>founders</strong>');
    expect(clean).toContain('font-size: 20px');
    expect(clean).toContain('Instrument Serif');
  });

  it('strips both rich HTML and legacy Markdown markers for plain-text previews and SEO', () => {
    expect(
      stripDescriptionFormatting('<h1>Keynote</h1><p>Join <strong>founders</strong> &amp; builders</p>'),
    ).toBe('Keynote\nJoin founders & builders');

    expect(
      stripDescriptionFormatting('# **Big Title**\n- **First** item with *emphasis*'),
    ).toBe('Big Title\nFirst item with emphasis');
  });

  it('renders sanitized rich HTML with headings, bold, font sizes, and font families', () => {
    const { container } = render(
      <FormattedDescription
        text={
          '<h1>Event Highlights</h1><h2>Schedule</h2><p>Welcome <strong>founders</strong> <span style="font-size: 24px; font-family: Georgia, \'Times New Roman\', serif">big text</span></p><ul><li>10:00 AM Keynote</li></ul>'
        }
      />,
    );

    expect(screen.getByRole('heading', { level: 3, name: 'Event Highlights' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 4, name: 'Schedule' })).toBeTruthy();
    expect(container.querySelector('strong')?.textContent).toBe('founders');
    const styled = screen.getByText('big text');
    expect(styled.style.fontSize).toBe('24px');
    expect(styled.style.fontFamily).toContain('Georgia');
    expect(container.querySelectorAll('ul li')).toHaveLength(1);
  });

  it('remains backwards-compatible with legacy markdown and plain text descriptions', () => {
    const { container } = render(
      <FormattedDescription text={'# Overview\nWelcome **founders** and *builders*!\n- Networking'} />,
    );

    expect(screen.getByRole('heading', { level: 3, name: 'Overview' })).toBeTruthy();
    expect(container.querySelector('strong')?.textContent).toBe('founders');
    expect(container.querySelector('em')?.textContent).toBe('builders');
  });
});
