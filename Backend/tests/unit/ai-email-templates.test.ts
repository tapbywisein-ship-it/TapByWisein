import {
  EVENT_EMAIL_TEMPLATE_KEYS,
  generateEventEmailTemplates,
} from '../../src/utils/aiEmail';
import { resolveEventEmailContent } from '../../src/utils/eventEmailTemplates';

// tests/setup.ts mocks @utils/email, so pull the real helpers for sanitizer checks.
const { renderCustomEventTemplateBody, renderCustomEventTemplateSubject } = jest.requireActual<
  typeof import('../../src/utils/email')
>('../../src/utils/email');

describe('generateEventEmailTemplates', () => {
  it('generates all 7 automated email templates tailored to the event', async () => {
    const result = await generateEventEmailTemplates({
      title: 'Founder Mixer Hyderabad',
      description: 'Meet seed-stage founders and operators.',
      location: 'T-Hub, Hyderabad',
      organizerName: 'Alex Rivera',
      organizerCompany: 'WiseIn',
      requiresApproval: true,
      tone: 'friendly',
    });

    expect(result.source).toBe('template');
    for (const key of EVENT_EMAIL_TEMPLATE_KEYS) {
      expect(result.templates[key]).toBeDefined();
      expect(result.templates[key]?.subject.length).toBeGreaterThan(0);
      expect(result.templates[key]?.body).toContain('{{attendeeName}}');
      expect(result.templates[key]?.body).toContain('{{eventTitle}}');
    }
  });

  it('produces 3 distinct, accurate tone variations (friendly, professional, energetic)', async () => {
    const friendly = await generateEventEmailTemplates({
      title: 'AI Demo Day',
      tone: 'friendly',
    });
    const professional = await generateEventEmailTemplates({
      title: 'AI Demo Day',
      tone: 'professional',
    });
    const energetic = await generateEventEmailTemplates({
      title: 'AI Demo Day',
      tone: 'energetic',
    });

    expect(friendly.templates.registrationSuccessful?.subject).not.toBe(
      professional.templates.registrationSuccessful?.subject
    );
    expect(professional.templates.registrationSuccessful?.subject).not.toBe(
      energetic.templates.registrationSuccessful?.subject
    );
    expect(friendly.templates.registrationRejected?.body).not.toContain('Looking forward to seeing you');
    expect(professional.templates.registrationRejected?.body).not.toContain('Looking forward to seeing you');
    expect(energetic.templates.registrationRejected?.body).not.toContain('Looking forward to seeing you');
  });
});

describe('custom event email template rendering', () => {
  it('escapes raw HTML in template and variable values before interpolating', () => {
    const html = renderCustomEventTemplateBody(
      '<script>alert(1)</script>Hi {{attendeeName}},\n\nWelcome to {{eventTitle}}!',
      {
        attendeeName: '<b>Priya</b>',
        eventTitle: 'Summit & Demo',
        eventDate: 'Mon, Dec 21, 6:00 PM',
        eventLocation: 'Hyderabad',
        organizerName: 'Alex',
        eventUrl: 'https://tapbywisein.com/e/123',
      }
    );

    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<b>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;Hi &lt;b&gt;Priya&lt;/b&gt;,');
    expect(html).toContain('<p>Welcome to Summit &amp; Demo!</p>');
  });

  it('strips newlines from rendered subject lines', () => {
    const subject = renderCustomEventTemplateSubject('Approved:\n{{eventTitle}}', {
      attendeeName: 'Priya',
      eventTitle: 'Demo Day',
      eventDate: 'Tomorrow',
      eventLocation: 'BLR',
      organizerName: 'Alex',
      eventUrl: 'https://tapbywisein.com/e/123',
    });
    expect(subject).toBe('Approved: Demo Day');
  });

  it('resolves stored event emailTemplates for each notification type', () => {
    const resolved = resolveEventEmailContent(
      {
        id: 'evt-1',
        title: 'Founders Dinner',
        startDate: new Date('2027-01-15T14:00:00.000Z'),
        locationType: 'IN_PERSON',
        city: 'Hyderabad',
        country: 'India',
        timezone: 'Asia/Kolkata',
        organizerName: 'Alex',
        emailTemplates: {
          registrationRejected: {
            subject: 'Update for {{eventTitle}}',
            body: 'Hi {{attendeeName}}, this round is full.',
            enabled: true,
          },
        },
      },
      'Siddi',
      'registrationRejected'
    );

    expect(resolved.enabled).toBe(true);
    expect(resolved.customSubject).toBe('Update for Founders Dinner');
    expect(resolved.customBodyHtml).toContain('Hi Siddi, this round is full.');
  });
});
