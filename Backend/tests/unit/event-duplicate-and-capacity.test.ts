import { describe, it, expect, beforeEach, jest } from '@jest/globals';

/* eslint-disable @typescript-eslint/no-explicit-any */
const prisma: any = {
  event: { findFirst: jest.fn(), create: jest.fn() },
  eventSpeaker: { create: jest.fn() },
  eventAgendaItem: { create: jest.fn() },
  eventQuestion: { create: jest.fn() },
  $transaction: jest.fn(),
};
jest.mock('@config/database', () => ({ __esModule: true, default: prisma, prisma }));
jest.mock('@modules/ambassadors/ambassadors.service', () => ({
  __esModule: true,
  default: { resolveReferralCode: jest.fn(async () => null) },
}));
jest.mock('@modules/notifications/notifications.service', () => ({
  __esModule: true,
  default: { createNotification: jest.fn(async () => undefined) },
}));
jest.mock('@modules/gamification/gamification.service', () => ({
  __esModule: true,
  default: { addScore: jest.fn(async () => undefined) },
}));
jest.mock('@modules/payments/payments.service', () => ({
  __esModule: true,
  default: {},
  paymentsConfigured: () => false,
}));

import eventsService from '../../src/modules/events/events.service';
import { createEventSchema, updateEventSchema } from '../../src/modules/events/events.validation';

describe('duplicateEvent & unlimited capacity validation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.$transaction.mockImplementation(async (fn: any) => fn(prisma));
  });

  it('copies questions, speakers, and agenda items when duplicating an event', async () => {
    const start = new Date('2027-05-01T10:00:00.000Z');
    const end = new Date('2027-05-01T12:00:00.000Z');
    prisma.event.findFirst.mockResolvedValue({
      id: 'evt-src',
      organizerId: 'org-1',
      organizerName: 'Alex Rivera',
      organizerCompany: 'WiseIn',
      title: 'Founder Mixer',
      description: 'Meet founders and builders.',
      startDate: start,
      endDate: end,
      locationType: 'IN_PERSON',
      address: '123 Main St',
      city: 'Hyderabad',
      state: 'Telangana',
      country: 'India',
      pincode: '500001',
      meetingUrl: null,
      latitude: 17.385,
      longitude: 78.4867,
      placeId: 'place-1',
      capacity: 0,
      ticketPrice: null,
      ticketTypes: null,
      emailTemplates: { enabled: false },
      coverImage: null,
      tags: ['startup'],
      category: 'Startup',
      theme: 'indigo',
      requiresApproval: false,
      waitlistEnabled: true,
      visibility: 'PUBLIC',
      timezone: 'Asia/Kolkata',
      registrationDeadline: null,
      communityId: null,
      speakers: [
        {
          id: 'sp-1',
          name: 'Priya Nair',
          title: 'CTO',
          company: 'Acme',
          bio: 'Builds apps',
          avatar: null,
          position: 0,
        },
      ],
      agendaItems: [
        {
          id: 'ag-1',
          startsAt: start,
          endsAt: end,
          title: 'Opening Keynote',
          description: 'Welcome',
          speakerId: 'sp-1',
        },
      ],
      questions: [
        {
          id: 'q-1',
          prompt: 'What is your role?',
          type: 'TEXT',
          options: null,
          required: true,
          position: 0,
        },
        {
          id: 'q-2',
          prompt: 'Describe your startup',
          type: 'TEXTAREA',
          options: null,
          required: false,
          position: 1,
        },
      ],
    });

    prisma.event.create.mockImplementation(async (args: any) => ({
      id: 'evt-copy',
      ...args.data,
    }));
    prisma.eventSpeaker.create.mockResolvedValue({ id: 'sp-copy-1' });
    prisma.eventAgendaItem.create.mockResolvedValue({ id: 'ag-copy-1' });
    prisma.eventQuestion.create.mockResolvedValue({ id: 'q-copy' });

    const cloned = await eventsService.duplicateEvent('evt-src', 'org-1');

    expect(cloned.id).toBe('evt-copy');
    expect(cloned.title).toBe('Founder Mixer (Copy)');
    expect(cloned.capacity).toBe(0);
    expect(prisma.eventSpeaker.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ eventId: 'evt-copy', name: 'Priya Nair' }),
    });
    expect(prisma.eventAgendaItem.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ eventId: 'evt-copy', speakerId: 'sp-copy-1', title: 'Opening Keynote' }),
    });
    expect(prisma.eventQuestion.create).toHaveBeenCalledTimes(2);
    expect(prisma.eventQuestion.create).toHaveBeenNthCalledWith(1, {
      data: expect.objectContaining({
        eventId: 'evt-copy',
        prompt: 'What is your role?',
        type: 'TEXT',
        required: true,
        position: 0,
      }),
    });
    expect(prisma.eventQuestion.create).toHaveBeenNthCalledWith(2, {
      data: expect.objectContaining({
        eventId: 'evt-copy',
        prompt: 'Describe your startup',
        type: 'TEXTAREA',
        required: false,
        position: 1,
      }),
    });
  });

  it('validates capacity=0 (unlimited) in createEventSchema and updateEventSchema', () => {
    const parsedCreate = createEventSchema.safeParse({
      title: 'Open Meetup',
      description: 'An open meetup for builders and founders.',
      startDate: new Date(Date.now() + 86_400_000).toISOString(),
      endDate: new Date(Date.now() + 90_000_000).toISOString(),
      category: 'Startup',
      capacity: 0,
    });
    expect(parsedCreate.success).toBe(true);
    if (parsedCreate.success) {
      expect(parsedCreate.data.capacity).toBe(0);
    }

    const parsedUpdate = updateEventSchema.safeParse({ capacity: 0 });
    expect(parsedUpdate.success).toBe(true);
  });
});
