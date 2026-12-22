import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { LocationPicker, simplifyAddressQuery } from './LocationPicker';

describe('LocationPicker', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    cleanup();
  });

  it('simplifies long pasted street+pincode addresses when geocoders need a cleaner query', () => {
    expect(
      simplifyAddressQuery('20, Inorbit Mall Rd, Vittal Rao Nagar, Madhapur, Hyderabad, Telangana 500032'),
    ).toBe('Inorbit Mall Rd, Hyderabad, Telangana');
  });

  it('renders live location suggestions without a Google Maps key and calls onPick cleanly', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        features: [
          {
            geometry: { coordinates: [78.3869, 17.4348] },
            properties: {
              osm_id: 123456,
              osm_type: 'W',
              name: 'Inorbit Mall Cyberabad',
              street: 'Inorbit Mall Road',
              district: 'Madhapur',
              city: 'Hyderabad',
              state: 'Telangana',
              country: 'India',
              postcode: '500081',
            },
          },
        ],
      }),
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const onPick = vi.fn();
    const { rerender } = render(<LocationPicker onPick={onPick} />);

    expect(screen.queryByText(/VITE_GOOGLE_MAPS_API_KEY/i)).toBeNull();

    const input = screen.getByPlaceholderText(/Search venue, street, area, or city/i);
    fireEvent.change(input, { target: { value: 'Inorbit Mall Hyderabad' } });

    await waitFor(
      () => {
        expect(screen.getByText('Inorbit Mall Cyberabad')).toBeTruthy();
      },
      { timeout: 3000 },
    );

    fireEvent.click(screen.getByRole('option'));

    await waitFor(() => {
      expect(onPick).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Inorbit Mall Cyberabad',
          city: 'Hyderabad',
          state: 'Telangana',
          country: 'India',
          pincode: '500081',
          latitude: 17.4348,
          longitude: 78.3869,
          placeId: 'osm:photon:W123456',
        }),
      );
    });

    rerender(<LocationPicker latitude={17.4348} longitude={78.3869} placeId="osm:photon:W123456" onPick={onPick} />);
    expect(screen.getByTitle('Event location map preview')).toBeTruthy();
    const link = screen.getByRole('link', { name: /Open in Google Maps/i }) as HTMLAnchorElement;
    expect(link.href).toContain('destination=17.4348,78.3869');
    expect(link.href).not.toContain('destination_place_id=osm');
  });

  it('falls back to Nominatim and simplified query when Photon returns no hits for a full address', async () => {
    const fetchMock = vi
      .fn()
      // 1) Photon full query -> 0
      .mockResolvedValueOnce({ ok: true, json: async () => ({ features: [] }) })
      // 2) Nominatim full query -> 0
      .mockResolvedValueOnce({ ok: true, json: async () => [] })
      // 3) Photon simplified query -> 1 hit
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          features: [
            {
              geometry: { coordinates: [78.3783, 17.4386] },
              properties: {
                osm_id: 999,
                osm_type: 'W',
                name: 'Inorbit Mall Rd',
                city: 'Hyderabad',
                state: 'Telangana',
                country: 'India',
                postcode: '500081',
              },
            },
          ],
        }),
      });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<LocationPicker onPick={vi.fn()} />);

    const input = screen.getByPlaceholderText(/Search venue, street, area, or city/i);
    fireEvent.change(input, {
      target: { value: '20, Inorbit Mall Rd, Vittal Rao Nagar, Madhapur, Hyderabad, Telangana 500032' },
    });

    await waitFor(
      () => {
        expect(screen.getByText('Inorbit Mall Rd')).toBeTruthy();
      },
      { timeout: 3000 },
    );

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(String(fetchMock.mock.calls[2][0])).toContain(encodeURIComponent('Inorbit Mall Rd, Hyderabad, Telangana'));
  });
});
