
import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach,
} from 'vitest';

import {
  render,
  screen,
  fireEvent,
  cleanup,
} from '@testing-library/react';

import { MemoryRouter } from 'react-router-dom';
import {
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';

import React from 'react';

// ── Mocks ──────────────────────────────────────────────────────────────────────

vi.mock('framer-motion', () => ({
  motion: {
    div: (props: unknown) => (
      <div {...(props as React.HTMLAttributes<HTMLDivElement>)} />
    ),
  },
  AnimatePresence: ({
    children,
  }: {
    children: React.ReactNode;
  }) => <>{children}</>,
}));

vi.mock('@/components/OrganizerLayout', () => ({
  OrganizerLayout: ({
    children,
  }: {
    children: React.ReactNode;
  }) => <div>{children}</div>,
}));

vi.mock('@/components/ui/button', () => ({
  Button: ({
    children,
    onClick,
    disabled,
  }: {
    children: React.ReactNode;
    onClick?: () => void;
    disabled?: boolean;
  }) => (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  ),
}));

vi.mock('@/components/ui/input', () => ({
  Input: (
    props: React.InputHTMLAttributes<HTMLInputElement>,
  ) => <input {...props} />,
}));

vi.mock('@/hooks/useOrganizer', () => ({
  useCreateEvent: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
  }),
  usePublishEvent: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
  }),
  useUpdateEvent: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
  }),
  useRequestOrganizer: () => ({
    mutate: vi.fn(),
    isPending: false,
  }),
}));

// These tests only check the form UI.
// API requests are intentionally kept pending.
vi.mock('@/services/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/api')>()),
  apiFetch: () => new Promise(() => {}),
}));

vi.mock('sonner', () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
  },
}));

// Import after mocks.
import CreateEventPage from './CreateEvent';

// ── Query Client and Render Helper ────────────────────────────────────────────

let queryClient: QueryClient | undefined;

const renderPage = () => {
  queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        gcTime: 0,
      },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <CreateEventPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

// ── Tests ──────────────────────────────────────────────────────────────────────

describe('CreateEvent - Event Type UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(async () => {
    cleanup();

    if (queryClient) {
      await queryClient.cancelQueries();
      queryClient.clear();
      queryClient = undefined;
    }
  });

  it('shows only "In Person" (no "Virtual" or "Hybrid")', () => {
    renderPage();

    fireEvent.click(
      screen.getByText(/Add Event Location/i),
    );

    const inPersonMatches = screen.getAllByText(/In Person/i);

    expect(inPersonMatches.length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/Virtual/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Hybrid/i)).not.toBeInTheDocument();
  });

  it('hides multiple ticket tiers for free events and allocates seats (10/30/60) for paid tiers', () => {
    renderPage();

    expect(screen.queryByText(/Multiple ticket tiers/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('Paid'));

    const multiTierLabel = screen.getByText(/Multiple ticket tiers/i);

    fireEvent.click(multiTierLabel);

    expect(screen.getByDisplayValue('10')).toBeInTheDocument();
    expect(screen.getByDisplayValue('30')).toBeInTheDocument();
    expect(screen.getByDisplayValue('60')).toBeInTheDocument();
    expect(screen.getByText(/Fully allocated/i)).toBeInTheDocument();
  });

  it('renders the About textarea with auto-resizing styles and no scrollbar', () => {
    renderPage();

    const textarea = screen.getByPlaceholderText(/Tell attendees what to expect/i) as HTMLTextAreaElement;
    expect(textarea).toBeInTheDocument();
    expect(textarea.className).toContain('overflow-hidden');
    expect(textarea.className).toContain('min-h-[96px]');
    expect(textarea.className).toContain('resize-none');
  });

  it('updates form description and handles typing into the About textarea', () => {
    renderPage();

    const textarea = screen.getByPlaceholderText(/Tell attendees what to expect/i) as HTMLTextAreaElement;
    const testText = 'Join us for an exciting deep-dive into fullstack development and open source networking.';

    fireEvent.change(textarea, { target: { value: testText } });
    expect(textarea.value).toBe(testText);

    // Also verify deleting text
    fireEvent.change(textarea, { target: { value: '' } });
    expect(textarea.value).toBe('');
  });

  it('renders a CSS-grid mirror for stable auto-resizing without JS height oscillation', () => {
    renderPage();

    const textarea = screen.getByPlaceholderText(/Tell attendees what to expect/i) as HTMLTextAreaElement;
    const mirror = textarea.parentElement?.querySelector('[aria-hidden="true"]') as HTMLDivElement;
    expect(mirror).toBeInTheDocument();

    const longText = Array.from({ length: 20 }, (_, i) => `Line ${i + 1}: Long event description content.`).join('\n');
    fireEvent.change(textarea, { target: { value: longText } });
    expect(textarea.value).toBe(longText);
    expect(mirror.textContent).toBe(longText);
    expect(textarea.style.height).toBe('');

    fireEvent.change(textarea, { target: { value: '' } });
    expect(textarea.value).toBe('');
    expect(mirror.textContent).toBe(' ');
  });

  it('allows adding custom registration questions with multiple response formats', () => {
    renderPage();

    fireEvent.click(screen.getByText(/Add question/i));
    const promptInput = screen.getByPlaceholderText('Question 1') as HTMLInputElement;
    expect(promptInput).toBeInTheDocument();

    fireEvent.change(promptInput, { target: { value: 'Are you attending in person?' } });
    expect(promptInput.value).toBe('Are you attending in person?');
    expect(screen.getByText('Short answer text')).toBeInTheDocument();
  });
});
