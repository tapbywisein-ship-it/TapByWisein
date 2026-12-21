import { describe, it, expect, beforeEach, jest } from '@jest/globals';

/* eslint-disable @typescript-eslint/no-explicit-any */
const prisma: any = {
  event: { findFirst: jest.fn() },
  eventRegistration: { findMany: jest.fn(), count: jest.fn() },
};

jest.mock('@config/database', () => ({ __esModule: true, default: prisma, prisma }));
jest.mock('@jobs/email.queue', () => ({ __esModule: true, addEmailJob: jest.fn() }));
jest.mock('@modules/auth/auth.service', () => ({ __esModule: true, default: {} }));
jest.mock('@utils/email', () => ({
  __esModule: true,
  sendEmail: jest.fn(),
  inviteClaimEmail: jest.fn(),
  plainTextToEmailHtml: jest.fn(),
}));

import organizerService from '../../src/modules/organizer/organizer.service';

describe('OrganizerService.getEventGuests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.event.findFirst.mockResolvedValue({
      id: 'event-1',
      title: '1-to-1 Conversations',
      capacity: 100,
    });
    prisma.eventRegistration.findMany.mockResolvedValue([]);
    prisma.eventRegistration.count.mockImplementation(async ({ where }: any) => {
      if (where?.user) return 5; // filtered search count
      if (where?.checkedIn === true) return 12;
      if (where?.status === 'WAITLISTED') return 3;
      if (where?.status?.not === 'CANCELLED') return 48;
      return 50; // total registrations for eventId
    });
  });

  it('returns event-wide summary counts independent of pagination and search', async () => {
    const result = await organizerService.getEventGuests(
      'event-1',
      'org-1',
      2,
      20,
      'rahul',
      undefined,
      'name'
    );

    expect(result.pagination).toEqual({
      page: 2,
      limit: 20,
      total: 5,
      totalPages: 1,
      hasNext: false,
      hasPrev: true,
    });
    expect(result.summary).toEqual({
      total: 50,
      checkedIn: 12,
      waitlisted: 3,
      active: 48,
    });
    expect(prisma.eventRegistration.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 20,
        take: 20,
        orderBy: [
          { user: { profile: { firstName: 'asc' } } },
          { user: { profile: { lastName: 'asc' } } },
          { user: { email: 'asc' } },
        ],
      })
    );
  });

  it('passes requested limit up to MAX_LIMIT and status/registered ordering', async () => {
    await organizerService.getEventGuests('event-1', 'org-1', 1, 50, undefined, undefined, 'status');
    expect(prisma.eventRegistration.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 0,
        take: 50,
        orderBy: [{ status: 'asc' }, { registeredAt: 'desc' }],
      })
    );

    await organizerService.getEventGuests('event-1', 'org-1', 1, 50, undefined, undefined, 'registered');
    expect(prisma.eventRegistration.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        orderBy: { registeredAt: 'desc' },
      })
    );
  });
});
