import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useAppStore } from '@/store/appStore';

const mockProfileRes = vi.hoisted(() => ({
  data: {
    email: 'shivaji@example.com',
    username: 'shivaji',
    profile: {
      firstName: 'Shivaji',
      lastName: 'C',
      position: 'Founder',
      company: 'TapByWiseIN',
      skills: ['Tech', 'Startups'],
    },
  },
  isLoading: false,
}));

const mockUpdateMut = vi.hoisted(() => ({ mutateAsync: vi.fn(), isPending: false }));

vi.mock('@/hooks/useProfile', () => ({
  useMyProfile: () => mockProfileRes,
  useUpdateProfile: () => mockUpdateMut,
}));

vi.mock('@/hooks/useFounderCard', () => ({
  useMyCard: () => ({ data: null, isLoading: false }),
  useUpdateCard: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock('./DigitalCardEditor', () => ({
  DigitalCardEditor: () => null,
}));

vi.mock('./WalletModal', () => ({
  WalletModal: () => null,
}));

import { DigitalCardTab } from './DigitalCardTab';

describe('DigitalCardTab QR modal & download', () => {
  beforeEach(() => {
    useAppStore.setState({
      user: {
        id: 'u-1',
        role: 'attendee',
        name: 'Shivaji C',
        username: 'shivaji',
        email: 'shivaji@example.com',
      } as never,
    });
  });

  it('displays the QR code modal and exports the actual card QR SVG (not an unrelated page SVG)', () => {
    const createObjectUrlSpy = vi.fn((_obj: Blob) => 'blob:qr-svg');
    const revokeObjectUrlSpy = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectUrlSpy, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectUrlSpy, configurable: true });
    const serializeSpy = vi.spyOn(XMLSerializer.prototype, 'serializeToString');
    const getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue({ fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn(), imageSmoothingEnabled: false } as unknown as CanvasRenderingContext2D);

    render(
      <MemoryRouter>
        <div>
          {/* Unrelated earlier SVG in the DOM (like the navbar theme Moon icon) */}
          <svg data-testid="unrelated-moon-svg" viewBox="0 0 24 24">
            <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
          </svg>
          <DigitalCardTab />
        </div>
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: 'QR Code' }));
    expect(screen.getByText('Your Card QR Code')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Download QR' }));
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    expect(serializeSpy).toHaveBeenCalledTimes(1);

    const serializedSvg = serializeSpy.mock.results[0].value as string;
    expect(serializedSvg).not.toContain('M12 3a6 6 0 0 0 9 9');
    expect(serializedSvg).toContain('<svg');
    expect(createObjectUrlSpy.mock.calls[0][0].type).toContain('image/svg+xml');

    serializeSpy.mockRestore();
    getContextSpy.mockRestore();
  }, 15_000);
});
