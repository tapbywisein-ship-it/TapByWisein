import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { useAppStore } from '@/store/appStore';

vi.mock('@/components/ThemeToggle', () => ({ NavbarThemeToggle: () => null, ThemeToggle: () => null }));
vi.mock('@/components/AppBackgroundGrid', () => ({ AppBackgroundGrid: () => null }));
vi.mock('@/components/InstallPrompt', () => ({ InstallPrompt: () => null }));
vi.mock('@/components/NotificationBell', () => ({ NotificationBell: () => null }));
vi.mock('@/components/VerifyEmailBanner', () => ({ VerifyEmailBanner: () => null }));
vi.mock('@/components/SearchDialog', () => ({ SearchDialog: () => null }));
vi.mock('@/lib/socket', () => ({ useSocket: () => {} }));
vi.mock('@/hooks/useMessages', () => ({ useUnreadMessageCount: () => ({ data: 0 }) }));
vi.mock('@tanstack/react-query', async () => {
  const actual = await vi.importActual<typeof import('@tanstack/react-query')>('@tanstack/react-query');
  return {
    ...actual,
    useQuery: () => ({ data: 0 }),
  };
});

import { AppLayout } from './AppLayout';

describe('AppLayout sidebar user menu', () => {
  beforeEach(() => {
    useAppStore.setState({
      user: {
        id: 'att-1',
        role: 'attendee',
        name: 'Asha Rao',
        email: 'asha@example.com',
      } as never,
    });
  });

  it('shows Profile and Sign out options in the bottom-left sidebar user menu and opens /profile', () => {
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <Routes>
          <Route path="/dashboard" element={<AppLayout><div>Dashboard</div></AppLayout>} />
          <Route path="/profile" element={<div>Profile Page</div>} />
        </Routes>
      </MemoryRouter>
    );

    const buttons = screen.getAllByRole('button', { name: 'Account menu' });
    // First button is the desktop sidebar bottom-left user trigger
    const sidebarTrigger = buttons[0];
    sidebarTrigger.focus();
    fireEvent.keyDown(sidebarTrigger, { key: 'Enter', code: 'Enter' });

    const profileItem = screen.getByRole('menuitem', { name: 'Profile' });
    expect(profileItem).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Sign out' })).toBeTruthy();

    fireEvent.click(profileItem);
    expect(screen.getByText('Profile Page')).toBeTruthy();
  });
});
