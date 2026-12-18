import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

const mockUseEventGuests = vi.fn();

vi.mock('@/hooks/useOrganizer', () => ({
  orgKeys: { guests: (id: string) => ['organizer', 'guests', id] },
  useEventGuests: (...args: unknown[]) => mockUseEventGuests(...args),
  useCheckInAttendee: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock('@/components/OrganizerEventLayout', () => ({
  useEventContext: () => ({ isLoading: false }),
}));

vi.mock('@/services/organizer.service', () => ({
  organizerService: {
    listPendingApprovals: vi.fn(async () => ({ data: [] })),
    actionPendingApproval: vi.fn(),
    setEventRole: vi.fn(),
    refundAttendee: vi.fn(),
  },
}));

vi.mock('@/components/CsvImportDialog', () => ({
  CsvImportDialog: () => null,
}));

vi.mock('@/components/RoleBadge', () => ({
  RoleBadge: () => null,
}));

import GuestsTab from './GuestsTab';

function renderGuestsTab() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/organizer/events/evt-1/guests']}>
        <Routes>
          <Route path="/organizer/events/:id/guests" element={<GuestsTab />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('GuestsTab summary and pagination', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseEventGuests.mockImplementation((_id: string, params: { page?: number }) => {
      const page = params?.page ?? 1;
      return {
        isLoading: false,
        data: {
          guests: [
            {
              id: `reg-${page}`,
              userId: `user-${page}`,
              status: 'REGISTERED',
              eventRole: 'ATTENDEE',
              checkedIn: false,
              registeredAt: '2026-12-01T10:00:00.000Z',
              email: `guest${page}@example.com`,
              profile: { firstName: 'Guest', lastName: `${page}` },
            },
          ],
          pagination: {
            page,
            limit: 50,
            total: 75,
            totalPages: 2,
            hasNext: page < 2,
            hasPrev: page > 1,
          },
          summary: {
            total: 75,
            checkedIn: 12,
            waitlisted: 3,
            active: 74,
          },
        },
      };
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('displays event-wide summary totals instead of page length and paginates between pages', () => {
    renderGuestsTab();

    expect(mockUseEventGuests).toHaveBeenCalledWith(
      'evt-1',
      expect.objectContaining({ page: 1, limit: 50, sortBy: 'name' })
    );
    expect(screen.getByText('75')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByText('Page 1 of 2 · 75 guests')).toBeInTheDocument();

    const buttons = screen.getAllByRole('button');
    const nextButton = buttons[buttons.length - 1];
    fireEvent.click(nextButton);

    expect(mockUseEventGuests).toHaveBeenLastCalledWith(
      'evt-1',
      expect.objectContaining({ page: 2, limit: 50, sortBy: 'name' })
    );
    expect(screen.getByText('Page 2 of 2 · 75 guests')).toBeInTheDocument();
  });
});
