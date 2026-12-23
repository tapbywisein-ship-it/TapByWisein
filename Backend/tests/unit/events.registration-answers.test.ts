import { describe, it, expect, beforeEach, jest } from '@jest/globals';

// The database is faked: these tests check what registerForEvent does with the
// host's questions, without a real database or any secrets.
/* eslint-disable @typescript-eslint/no-explicit-any */
const prisma: any = {
  event: { findFirst: jest.fn() },
  user: { findUnique: jest.fn(), create: jest.fn() },
  eventQuestion: { findMany: jest.fn() },
  eventRegistration: { findUnique: jest.fn(), create: jest.fn(), update: jest.fn(), count: jest.fn() },
  registrationAnswer: { createMany: jest.fn() },
  lead: { upsert: jest.fn() },
  $transaction: jest.fn(),
  $executeRawUnsafe: jest.fn(),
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
// Guest RSVP sends a confirmation email; never send real mail from tests.
jest.mock('@utils/email', () => ({
  __esModule: true,
  ...(jest.requireActual('@utils/email') as object),
  sendEmail: jest.fn(async () => undefined),
}));
jest.mock('@modules/payments/payments.service', () => ({
  __esModule: true,
  default: {},
  paymentsConfigured: () => false,
}));

import eventsService from '../../src/modules/events/events.service';

const EVENT_ID = 'event-1';
const USER_ID = 'user-1';
const requiredQuestion = { id: 'q-required', prompt: 'Your company?' };

const setUp = ({ full = false } = {}) => {
  prisma.event.findFirst.mockResolvedValue({
    id: EVENT_ID,
    title: 'Demo',
    organizerId: 'org-1',
    capacity: full ? 1 : 100,
    requiresApproval: false,
    ticketTiers: null,
    price: 0,
    _count: { registrations: full ? 1 : 0 },
  });
  // findMany is asked for required questions first, then for the answered ones.
  prisma.eventQuestion.findMany.mockImplementation(async (args: any) =>
    args.where.required ? [requiredQuestion] : [{ id: 'q-required' }]
  );
  prisma.eventRegistration.findUnique.mockResolvedValue(null);
  prisma.eventRegistration.count.mockResolvedValue(0);
  prisma.eventRegistration.create.mockImplementation(async (args: any) => ({ id: 'reg-1', ...args.data }));
  prisma.$transaction.mockImplementation(async (fn: any) => fn(prisma));
  prisma.$executeRawUnsafe.mockResolvedValue(1);
  prisma.registrationAnswer.createMany.mockResolvedValue({ count: 1 });
  prisma.lead.upsert.mockResolvedValue({});
};

describe('registerForEvent and the host\'s questions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // The confirmation email isn't what's being tested here.
    // (It's private, hence the cast.)
    jest.spyOn(eventsService as any, 'sendRegistrationConfirmation').mockResolvedValue(undefined as never);
  });

  it('rejects a registration that sends no answers when a question is required, and saves nothing', async () => {
    setUp();
    await expect(eventsService.registerForEvent(EVENT_ID, USER_ID)).rejects.toThrow(
      'Please answer required question: "Your company?"'
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.eventRegistration.create).not.toHaveBeenCalled();
  });

  it('rejects a blank answer to a required question before registering', async () => {
    setUp();
    await expect(
      eventsService.registerForEvent(EVENT_ID, USER_ID, [{ questionId: 'q-required', answer: '   ' }])
    ).rejects.toThrow('Please answer required question');
    expect(prisma.eventRegistration.create).not.toHaveBeenCalled();
  });

  it('registers and saves the answers when the required question is answered', async () => {
    setUp();
    const result = await eventsService.registerForEvent(EVENT_ID, USER_ID, [
      { questionId: 'q-required', answer: '  Acme  ' },
    ]);
    expect(result.registration.status).toBe('REGISTERED');
    expect(prisma.registrationAnswer.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [{ registrationId: 'reg-1', questionId: 'q-required', answer: 'Acme' }],
      })
    );
  });

  it('saves the answers on the waitlist path too', async () => {
    setUp({ full: true });
    const result = await eventsService.registerForEvent(EVENT_ID, USER_ID, [
      { questionId: 'q-required', answer: 'Acme' },
    ]);
    expect(result.registration.status).toBe('WAITLISTED');
    expect(prisma.registrationAnswer.createMany).toHaveBeenCalledTimes(1);
  });

  it('rejects a short-answer (TEXT) response that exceeds 50 words', async () => {
    setUp();
    prisma.eventQuestion.findMany.mockImplementation(async (args: any) =>
      args.where.required
        ? [{ id: 'q-short', prompt: 'Your bio?' }]
        : [{ id: 'q-short', prompt: 'Your bio?', type: 'TEXT' }]
    );
    const over50Words = Array.from({ length: 51 }, (_, i) => `word${i}`).join(' ');
    await expect(
      eventsService.registerForEvent(EVENT_ID, USER_ID, [{ questionId: 'q-short', answer: over50Words }])
    ).rejects.toThrow('exceeds the 50-word limit');
    expect(prisma.eventRegistration.create).not.toHaveBeenCalled();
  });

  it('allows up to 300 words for a long-answer (TEXTAREA) response and rejects over 300 words', async () => {
    setUp();
    prisma.eventQuestion.findMany.mockImplementation(async (args: any) =>
      args.where.required
        ? [{ id: 'q-long', prompt: 'Tell us more' }]
        : [{ id: 'q-long', prompt: 'Tell us more', type: 'TEXTAREA' }]
    );
    const exact100Words = Array.from({ length: 100 }, (_, i) => `word${i}`).join(' ');
    const ok = await eventsService.registerForEvent(EVENT_ID, USER_ID, [
      { questionId: 'q-long', answer: exact100Words },
    ]);
    expect(ok.registration.status).toBe('REGISTERED');

    const over300Words = Array.from({ length: 301 }, (_, i) => `word${i}`).join(' ');
    await expect(
      eventsService.registerForEvent(EVENT_ID, USER_ID, [{ questionId: 'q-long', answer: over300Words }])
    ).rejects.toThrow('exceeds the 300-word limit');
  });

  it('treats capacity=0 as unlimited and registers directly instead of waitlisting', async () => {
    setUp();
    prisma.event.findFirst.mockResolvedValue({
      id: EVENT_ID,
      title: 'Unlimited Demo',
      organizerId: 'org-1',
      capacity: 0,
      requiresApproval: false,
      ticketTiers: null,
      price: 0,
      _count: { registrations: 500 },
    });
    prisma.eventRegistration.count.mockResolvedValue(500);
    const result = await eventsService.registerForEvent(EVENT_ID, USER_ID, [
      { questionId: 'q-required', answer: 'Acme' },
    ]);
    expect(result.registration.status).toBe('REGISTERED');
  });

});

describe('guest RSVP and the host\'s questions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.restoreAllMocks();
  });

  it('rejects a guest who skips a required question, before creating an account', async () => {
    setUp();
    await expect(
      eventsService.rsvpGuest(EVENT_ID, { name: 'New Guest', email: 'guest@example.com' })
    ).rejects.toThrow('Please answer required question: "Your company?"');
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
    expect(prisma.user.create).not.toHaveBeenCalled();
    expect(prisma.eventRegistration.create).not.toHaveBeenCalled();
  });

  it("passes the guest's answers on to the registration", async () => {
    setUp();
    prisma.user.findUnique.mockResolvedValue({
      id: USER_ID,
      email: 'guest@example.com',
      password: null,
      isActive: true,
      deletedAt: null,
      profile: { firstName: 'New', lastName: 'Guest' },
    });
    // Registration itself is covered above; check only what the guest path hands it.
    const register = jest
      .spyOn(eventsService, 'registerForEvent')
      .mockResolvedValue({ registration: { id: 'reg-1', status: 'REGISTERED' } } as never);
    const answers = [{ questionId: 'q-required', answer: 'Acme' }];

    await eventsService.rsvpGuest(EVENT_ID, { name: 'New Guest', email: 'guest@example.com', answers }).catch(
      // The confirmation email and sign-in details after registering aren't under test.
      () => undefined
    );

    expect(register).toHaveBeenCalledWith(EVENT_ID, USER_ID, answers);
  });
});
