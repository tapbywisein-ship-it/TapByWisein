import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ProfilePage from './Profile';
import { getCroppedDimensions } from '@/components/AvatarCropModal';

const mutateAsyncMock = vi.fn().mockResolvedValue({});
const mutateMock = vi.fn();

vi.mock('@/components/PortalLayout', () => ({
  PortalLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/components/CardBlocksEditor', () => ({
  CardBlocksEditor: () => <div data-testid="card-blocks-editor" />,
}));
vi.mock('@/components/PlanSection', () => ({
  PlanSection: () => <div data-testid="plan-section" />,
}));
vi.mock('@/components/BecomeOrganizerDialog', () => ({
  BecomeOrganizerDialog: () => null,
}));

vi.mock('@/hooks/useEvents', () => ({
  useMyRegistrations: () => ({ data: { registrations: [] } }),
}));
vi.mock('@/hooks/useOrganizer', () => ({
  useMyOrgEvents: () => ({ data: { events: [] } }),
}));
vi.mock('@/store/appStore', () => ({
  useAppStore: (selector: (s: unknown) => unknown) =>
    selector({
      user: {
        id: 'u-1',
        email: 'shetty@example.com',
        name: 'Bonagiri Shetty',
        role: 'attendee',
        fkScore: 10,
        cardStatus: 'active',
      },
    }),
}));

vi.mock('@/hooks/useProfile', () => ({
  useMyProfile: () => ({
    isLoading: false,
    data: {
      email: 'shetty@example.com',
      username: 'shetty',
      profile: {
        firstName: 'Bonagiri',
        lastName: 'Shetty',
        avatar: 'https://cdn.example.com/avatar.jpg',
        bio: 'Builder & Product Enthusiast',
        skills: ['Python'],
        interests: [],
        lookingFor: [],
        openTo: [],
      },
    },
  }),
  useUpdateProfile: () => ({
    mutateAsync: mutateAsyncMock,
    mutate: mutateMock,
    isPending: false,
  }),
}));

function renderProfile() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('ProfilePage mobile/desktop improvements', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    if (!URL.createObjectURL) {
      URL.createObjectURL = vi.fn(() => 'blob:mock-avatar');
      URL.revokeObjectURL = vi.fn();
    }
  });

  afterEach(() => {
    cleanup();
  });

  it('opens a full-size profile photo viewer when clicking the profile image', () => {
    renderProfile();

    fireEvent.click(screen.getByLabelText('View profile image'));
    const fullImg = screen.getByAltText("Bonagiri Shetty's profile photo") as HTMLImageElement;
    expect(fullImg).toBeInTheDocument();
    expect(fullImg.src).toBe('https://cdn.example.com/avatar.jpg');
  });

  it('opens the circular grid cropper when selecting a new profile photo and clamps zoom/pan bounds', () => {
    renderProfile();

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['mock-bytes'], 'portrait.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [file] } });

    expect(screen.getByText('Adjust Profile Photo')).toBeInTheDocument();
    expect(screen.getByTestId('avatar-crop-viewport')).toBeInTheDocument();
    expect(screen.getByLabelText('Zoom photo')).toBeInTheDocument();

    // Tall phone screenshot (e.g. 9:19) scales width to 260px and leaves vertical pan slack
    const dims = getCroppedDimensions(900, 1900, 1);
    expect(dims.dispW).toBeCloseTo(260, 1);
    expect(dims.maxX).toBeCloseTo(0, 1);
    expect(dims.maxY).toBeGreaterThan(100);
  });

  it('adds and removes skills instantly in draft state without calling updateProfile until Save is clicked', async () => {
    renderProfile();

    fireEvent.click(screen.getByRole('button', { name: /Edit/i }));

    const skillInput = screen.getByPlaceholderText('Add a skill…');
    fireEvent.change(skillInput, { target: { value: 'sql' } });
    const addButtons = screen.getAllByRole('button', { name: 'Add' });
    fireEvent.click(addButtons[0]);

    fireEvent.change(skillInput, { target: { value: 'React' } });
    fireEvent.click(addButtons[0]);

    // Rejects person names and unrecognized non-skill words
    fireEvent.change(skillInput, { target: { value: 'Chaitra' } });
    fireEvent.click(addButtons[0]);
    expect(screen.getByText(/Please enter a recognized skill/i)).toBeInTheDocument();
    expect(screen.queryByText('Chaitra')).toBeNull();

    // Rejects case-insensitive / whitespace duplicates cleanly with inline feedback
    fireEvent.change(skillInput, { target: { value: '  python  ' } });
    fireEvent.click(addButtons[0]);
    expect(screen.getByText('"Python" is already added.')).toBeInTheDocument();
    expect(screen.getAllByText(/^python$/i)).toHaveLength(1);

    // Skills render immediately (with normalized casing) and zero per-tag API calls
    expect(screen.getByText('SQL')).toBeInTheDocument();
    expect(screen.getByText('React')).toBeInTheDocument();
    expect(mutateMock).not.toHaveBeenCalled();
    expect(mutateAsyncMock).not.toHaveBeenCalled();

    // Single Save submits all edits together
    fireEvent.click(screen.getByRole('button', { name: /Save/i }));
    await waitFor(() => {
      expect(mutateAsyncMock).toHaveBeenCalledTimes(1);
    });
    expect(mutateAsyncMock).toHaveBeenCalledWith(
      expect.objectContaining({
        skills: ['Python', 'SQL', 'React'],
      }),
    );
  });
});
