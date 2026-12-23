import {
  isAutomatedEmailsEnabled,
  isEventTemplateEnabled,
  resolveEventEmailContent,
} from '@utils/eventEmailTemplates';
import { createEventSchema } from '@modules/events/events.validation';

describe('eventEmailTemplates master On/Off toggle', () => {
  const sampleEvent = {
    id: 'evt-1',
    title: 'Startup Meetup',
    startDate: new Date('2027-02-01T10:00:00.000Z'),
    locationType: 'IN_PERSON',
    address: 'T-Hub',
    city: 'Hyderabad',
    country: 'India',
    timezone: 'Asia/Kolkata',
  };

  it('defaults to enabled when emailTemplates is omitted or has no enabled:false flag', () => {
    expect(isAutomatedEmailsEnabled(undefined)).toBe(true);
    expect(isEventTemplateEnabled(undefined, 'registrationSuccessful')).toBe(true);
    expect(resolveEventEmailContent(sampleEvent, 'Alex', 'reminder1Day').enabled).toBe(true);
  });

  it('disables all notifications when master enabled is false even without per-key templates', () => {
    const raw = { enabled: false };
    expect(isAutomatedEmailsEnabled(raw)).toBe(false);
    expect(isEventTemplateEnabled(raw, 'registrationSuccessful')).toBe(false);
    expect(isEventTemplateEnabled(raw, 'reminder3Days')).toBe(false);
    expect(
      resolveEventEmailContent({ ...sampleEvent, emailTemplates: raw }, 'Alex', 'eventDayCheck').enabled,
    ).toBe(false);
  });

  it('overrides per-template enabled:true when master toggle is false', () => {
    const raw = {
      enabled: false,
      registrationSuccessful: { subject: 'Subj', body: 'Body', enabled: true },
    };
    expect(resolveEventEmailContent({ ...sampleEvent, emailTemplates: raw }, 'Alex', 'registrationSuccessful').enabled).toBe(false);
  });

  it('validates emailTemplates with enabled:false in createEventSchema', () => {
    const parsed = createEventSchema.safeParse({
      title: 'Founders Mixer',
      description: 'An evening meetup for startup founders in Hyderabad.',
      startDate: '2028-01-10T10:00:00.000Z',
      endDate: '2028-01-10T12:00:00.000Z',
      category: 'Startup',
      type: 'IN_PERSON',
      emailTemplates: { enabled: false },
    });
    expect(parsed.success).toBe(true);
  });
});
