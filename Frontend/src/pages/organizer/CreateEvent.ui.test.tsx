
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

import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { eventsService } from '@/services/events.service';
import { organizerService } from '@/services/organizer.service';
import { useAppStore } from '@/store/appStore';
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

  it('renders the About WYSIWYG editor with spellcheck disabled and no scrollbar', () => {
    renderPage();

    const editor = screen.getByLabelText('Event description') as HTMLDivElement;
    expect(editor).toBeInTheDocument();
    expect(editor.getAttribute('contenteditable')).toBe('true');
    expect(editor.getAttribute('spellcheck')).toBe('false');
    expect(editor.className).toContain('overflow-hidden');
    expect(editor.className).toContain('min-h-[112px]');
  });

  it('updates form description when typing into the About editor', () => {
    renderPage();

    const editor = screen.getByLabelText('Event description') as HTMLDivElement;
    editor.innerHTML = '<p>Join us for an exciting deep-dive into fullstack development.</p>';
    fireEvent.input(editor);

    expect(editor.textContent).toContain('Join us for an exciting deep-dive');
  });

  it('allows formatting selected text with Heading, Bold, font size +/-, and font family controls', () => {
    renderPage();

    const editor = screen.getByLabelText('Event description') as HTMLDivElement;
    editor.textContent = 'Schedule highlights';
    fireEvent.input(editor);

    const textNode = editor.firstChild!;
    const sel = window.getSelection()!;
    const selectWord = (start: number, end: number) => {
      const range = document.createRange();
      range.setStart(textNode, start);
      range.setEnd(textNode, end);
      sel.removeAllRanges();
      sel.addRange(range);
    };

    // Bold selected text visually via <strong>
    selectWord(9, 19);
    fireEvent.click(screen.getByLabelText('Bold'));
    expect(editor.querySelector('strong, b')?.textContent).toBe('highlights');

    // Clicking Bold again cleanly deselects bold without keeping it bold
    fireEvent.click(screen.getByLabelText('Bold'));
    expect(editor.querySelector('strong, b')).toBeNull();
    expect(editor.textContent).toBe('Schedule highlights');

    // Re-bold only "highlights" and adjust size + font strictly on that word
    const highlightsText = editor.lastChild!;
    const reSelect = document.createRange();
    reSelect.selectNodeContents(highlightsText);
    sel.removeAllRanges();
    sel.addRange(reSelect);
    fireEvent.click(screen.getByLabelText('Bold'));

    const boldEl = editor.querySelector('strong, b')!;
    const boldRange = document.createRange();
    boldRange.selectNodeContents(boldEl);
    sel.removeAllRanges();
    sel.addRange(boldRange);

    fireEvent.click(screen.getByLabelText('Increase font size'));
    expect(editor.querySelector('span')?.style.fontSize).toBe('16px');

    fireEvent.click(screen.getByLabelText('Decrease font size'));
    expect(editor.querySelector('span')?.style.fontSize).toBe('14px');

    // Change font family — only the selected span gets Instrument Serif, "Schedule " stays outside
    fireEvent.change(screen.getByLabelText('Font family'), { target: { value: 'serif' } });
    expect(editor.querySelector('span')?.style.fontFamily).toContain('Instrument Serif');
    expect(editor.querySelector('span')?.textContent).toBe('highlights');

    // Toggle Heading 1
    fireEvent.click(screen.getByLabelText('Heading 1'));
    expect(editor.querySelector('h1')).toBeTruthy();
  });

  it('allows adding custom registration questions with multiple response formats', () => {
    renderPage();

    fireEvent.click(screen.getByText(/Add question/i));
    const promptInput = screen.getByPlaceholderText('Question 1') as HTMLInputElement;
    expect(promptInput).toBeInTheDocument();

    fireEvent.change(promptInput, { target: { value: 'Are you attending in person?' } });
    expect(promptInput.value).toBe('Are you attending in person?');
    expect(screen.getByText(/Short answer · Up to 30 words/i)).toBeInTheDocument();
  });

  it('renders optional Organizer and Speakers fields and lets the host add speakers', () => {
    renderPage();

    const orgNameInput = screen.getByLabelText(/Organizer Name/i) as HTMLInputElement;
    const orgCompanyInput = screen.getByLabelText(/Organization \/ Company/i) as HTMLInputElement;
    expect(orgNameInput).toBeInTheDocument();
    expect(orgCompanyInput).toBeInTheDocument();

    fireEvent.change(orgNameInput, { target: { value: 'Alex Rivera' } });
    fireEvent.change(orgCompanyInput, { target: { value: 'WiseIn' } });
    expect(orgNameInput.value).toBe('Alex Rivera');
    expect(orgCompanyInput.value).toBe('WiseIn');

    // Organizer and Speakers are optional — not listed in "Still needed" hints
    expect(screen.queryByText(/Still needed:.*Organizer/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Still needed:.*Speaker/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByText(/Add speaker/i));
    const speakerNameInput = screen.getByPlaceholderText('Speaker name') as HTMLInputElement;
    const speakerTitleInput = screen.getByPlaceholderText(/Founder & CEO/i) as HTMLInputElement;
    const speakerCompanyInput = screen.getByPlaceholderText('Company or organization') as HTMLInputElement;
    const speakerBioInput = screen.getByPlaceholderText(/Short speaker bio/i) as HTMLTextAreaElement;

    fireEvent.change(speakerNameInput, { target: { value: 'Priya Nair' } });
    fireEvent.change(speakerTitleInput, { target: { value: 'CTO' } });
    fireEvent.change(speakerCompanyInput, { target: { value: 'Acme Labs' } });
    fireEvent.change(speakerBioInput, { target: { value: 'Builds developer tools.' } });

    expect(speakerNameInput.value).toBe('Priya Nair');
    expect(speakerTitleInput.value).toBe('CTO');
    expect(speakerCompanyInput.value).toBe('Acme Labs');
    expect(speakerBioInput.value).toBe('Builds developer tools.');

    fireEvent.click(screen.getByLabelText('Remove speaker'));
    expect(screen.queryByPlaceholderText('Speaker name')).not.toBeInTheDocument();
  });

  it('shows and pre-fills Questions, Speakers, and Organizer fields in edit mode', async () => {
    vi.spyOn(eventsService, 'getEvent').mockResolvedValue({
      data: {
        id: 'evt-1',
        title: 'Draft Event',
        description: 'A draft event description long enough.',
        startDate: '2027-01-10T10:00:00.000Z',
        endDate: '2027-01-10T12:00:00.000Z',
        timezone: 'UTC',
        locationType: 'IN_PERSON',
        address: '123 Main St',
        city: 'Hyderabad',
        state: 'Telangana',
        country: 'India',
        pincode: '500001',
        capacity: 100,
        ticketPrice: null,
        tags: [],
        status: 'DRAFT',
        category: 'Startup',
        requiresApproval: false,
        waitlistEnabled: true,
        visibility: 'PUBLIC',
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
        organizerId: 'org-1',
        organizerName: 'Alex Rivera',
        organizerCompany: 'WiseIn',
      },
    });
    vi.spyOn(eventsService, 'listQuestions').mockResolvedValue({
      data: [
        {
          id: '11111111-1111-1111-1111-111111111111',
          eventId: 'evt-1',
          prompt: 'Dietary preference?',
          type: 'TEXT',
          options: null,
          required: true,
          position: 0,
        },
      ],
    });
    vi.spyOn(eventsService, 'listSpeakers').mockResolvedValue({
      data: [
        {
          id: '22222222-2222-2222-2222-222222222222',
          eventId: 'evt-1',
          name: 'Priya Nair',
          title: 'CTO',
          company: 'Acme Labs',
          bio: 'Builds tools.',
          avatar: null,
          position: 0,
        },
      ],
    });

    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/organizer/events/evt-1/edit']}>
          <Routes>
            <Route path="/organizer/events/:id/edit" element={<CreateEventPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByDisplayValue('Dietary preference?')).toBeInTheDocument();
    expect(await screen.findByDisplayValue('Priya Nair')).toBeInTheDocument();
    expect(await screen.findByDisplayValue('Alex Rivera')).toBeInTheDocument();
    expect(screen.getByText('Save Changes')).toBeInTheDocument();
  });

  it('generates all 7 automated email templates with AI and displays them for editing', async () => {
    const genSpy = vi.spyOn(organizerService, 'generateEmailTemplates').mockResolvedValue({
      data: {
        source: 'template',
        templates: {
          registrationSuccessful: { subject: 'Reg OK {{eventTitle}}', body: 'Hi {{attendeeName}}, received.', enabled: true },
          registrationApproved: { subject: 'Approved {{eventTitle}}', body: 'You are approved!', enabled: true },
          registrationRejected: { subject: 'Update {{eventTitle}}', body: 'Declined.', enabled: true },
          reminder3Days: { subject: '3 days left', body: '3 days body', enabled: true },
          reminder1Day: { subject: '1 day left', body: '1 day body', enabled: true },
          reminder12Hours: { subject: '12h left', body: '12h body', enabled: true },
          eventDayCheck: { subject: 'Today?', body: 'Confirm today.', enabled: true },
        },
      },
    });

    renderPage();

    fireEvent.change(screen.getByPlaceholderText('Enter event name...'), {
      target: { value: 'Founder Summit' },
    });

    const generateButtons = screen.getAllByText(/Generate with AI/i);
    fireEvent.click(generateButtons[0]);

    expect(genSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Founder Summit',
      })
    );

    expect(await screen.findByDisplayValue('Reg OK {{eventTitle}}')).toBeInTheDocument();
    expect(screen.getByText('Registered')).toBeInTheDocument();
    expect(screen.getByText('Approved')).toBeInTheDocument();
    expect(screen.getByText('Rejected')).toBeInTheDocument();
    expect(screen.getByText('3 Days Before')).toBeInTheDocument();
    expect(screen.getByText('1 Day Before')).toBeInTheDocument();
    expect(screen.getByText('12 Hours Before')).toBeInTheDocument();
    expect(screen.getByText('Day-of Check')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Day-of Check'));
    expect(await screen.findByDisplayValue('Today?')).toBeInTheDocument();
  });

  it('allows toggling Automated Email Templates off and back on', () => {
    const prevAuth = useAppStore.getState();
    useAppStore.setState({
      isAuthenticated: true,
      user: { id: 'org-1', role: 'organizer' } as never,
    });

    try {
      renderPage();

      const toggle = screen.getByRole('switch', { name: /Toggle automated email templates/i });
      expect(toggle).toHaveAttribute('aria-checked', 'true');
      expect(screen.getByText(/Let AI write all 7 attendee notification emails/i)).toBeInTheDocument();

      fireEvent.click(toggle);
      expect(toggle).toHaveAttribute('aria-checked', 'false');
      expect(screen.getByText(/Automated attendee emails are turned off/i)).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /Turn On/i }));
      expect(toggle).toHaveAttribute('aria-checked', 'true');
      expect(screen.getByText(/Let AI write all 7 attendee notification emails/i)).toBeInTheDocument();
    } finally {
      useAppStore.setState({
        isAuthenticated: prevAuth.isAuthenticated,
        user: prevAuth.user,
      });
    }
  });

  it('supports toggling Unlimited capacity on and off and shows short/long question word limits', () => {
    const prevAuth = useAppStore.getState();
    useAppStore.setState({
      isAuthenticated: true,
      user: { id: 'org-1', role: 'organizer' } as never,
    });

    try {
      renderPage();

      const unlimitedBtn = screen.getByRole('button', { name: /^Unlimited$/i });
      const capInput = screen.getByLabelText(/Capacity limit/i) as HTMLInputElement;
      expect(capInput.value).toBe('100');
      expect(unlimitedBtn).toHaveAttribute('aria-pressed', 'false');

      fireEvent.click(unlimitedBtn);
      expect(unlimitedBtn).toHaveAttribute('aria-pressed', 'true');
      expect(capInput.value).toBe('');
      expect(screen.getByText(/No attendee limit — anyone can register/i)).toBeInTheDocument();

      fireEvent.click(unlimitedBtn);
      expect(unlimitedBtn).toHaveAttribute('aria-pressed', 'false');
      expect(capInput.value).toBe('100');

      fireEvent.click(screen.getByText(/Add question/i));
      expect(screen.getByText(/Short answer · Up to 30 words/i)).toBeInTheDocument();
    } finally {
      useAppStore.setState({
        isAuthenticated: prevAuth.isAuthenticated,
        user: prevAuth.user,
      });
    }
  });
});
