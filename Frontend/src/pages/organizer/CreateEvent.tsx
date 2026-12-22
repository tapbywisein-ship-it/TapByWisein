import { useState, useRef, useEffect } from 'react';
import { OrganizerLayout } from '@/components/OrganizerLayout';
import { PortalLayout } from '@/components/PortalLayout';
import { SignInModal } from '@/components/SignInModal';
import { RoleChoiceModal } from '@/components/RoleChoiceModal';
import { Surface } from '@/components/Surface';
import { LocationPicker, type PickedLocation } from '@/components/LocationPicker';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useNavigate, Navigate, useParams, Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useCreateEvent, useUpdateEvent, useRequestOrganizer } from '@/hooks/useOrganizer';
import { useEvent } from '@/hooks/useEvents';
import { useMyCommunities } from '@/hooks/useCommunities';
import { useAppStore } from '@/store/appStore';
import { payoutsService } from '@/services/payouts.service';
import { EVENT_THEMES, THEME_IDS } from '@/lib/eventThemes';
import { EVENT_CATEGORIES } from '@/constants/categories';
import { getCountryOptions, getStateOptions, getCityOptions, type GeoOption } from '@/lib/geo';
import { apiUpload } from '@/services/api';
import { eventsService, type EventQuestionType } from '@/services/events.service';
import type { EventEmailTemplatesMap } from '@/services/organizer.service';
import { EventEmailTemplatesSection } from '@/components/EventEmailTemplatesSection';
import { FormattedDescription } from '@/components/FormattedDescription';
import {
  applyWrapFormat,
  applyLinePrefix,
  stripDescriptionFormatting,
  type TextEditResult,
} from '@/lib/formatDescription';
import { toast } from 'sonner';
import { useTheme } from 'next-themes';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Calendar, Check, MapPin, Upload, X, Plus, Trash2, Shuffle, Globe, Building2, Loader2, AlertTriangle, ChevronDown, ChevronUp, Sparkles, Bold, Italic, Heading1, Heading2, List, Eye, Pencil,
} from 'lucide-react';

// ─── Constants ────────────────────────────────────────────────────────────────

const TIMEZONES = [
  { value: 'UTC',                 label: 'UTC (Coordinated Universal Time)' },
  { value: 'Asia/Kolkata',        label: 'IST - India (+05:30)' },
  { value: 'Asia/Dubai',          label: 'GST - Dubai (+04:00)' },
  { value: 'Asia/Singapore',      label: 'SGT - Singapore (+08:00)' },
  { value: 'Asia/Tokyo',          label: 'JST - Tokyo (+09:00)' },
  { value: 'Asia/Shanghai',       label: 'CST - Shanghai (+08:00)' },
  { value: 'Europe/London',       label: 'GMT - London (+00:00)' },
  { value: 'Europe/Paris',        label: 'CET - Paris (+01:00)' },
  { value: 'America/New_York',    label: 'EST - New York (-05:00)' },
  { value: 'America/Chicago',     label: 'CST - Chicago (-06:00)' },
  { value: 'America/Los_Angeles', label: 'PST - Los Angeles (-08:00)' },
  { value: 'Australia/Sydney',    label: 'AEDT - Sydney (+11:00)' },
];

const DEFAULT_TICKET_TYPES: TicketType[] = [
  {
    id: 'premium',
    name: 'Premium',
    price: 5000,
    count: 10,
    benefits: ['VIP seating', 'Networking dinner', 'Speaker meet & greet', 'Swag bag'],
    color: 'gold',
    isEnabled: true,
  },
  {
    id: 'silver',
    name: 'Silver',
    price: 2000,
    count: 30,
    benefits: ['Reserved seating', 'Lunch included', 'Networking session'],
    color: 'silver',
    isEnabled: true,
  },
  {
    id: 'basic',
    name: 'Basic',
    price: 500,
    count: 60,
    benefits: ['General admission', 'Coffee breaks'],
    color: 'blue',
    isEnabled: true,
  },
];

const TICKET_COLORS: Record<string, string> = {
  gold:   'from-amber-500/20 to-yellow-500/20 border-amber-500/40',
  silver: 'from-slate-400/20 to-gray-300/20 border-slate-400/40',
  blue:   'from-blue-500/20 to-indigo-500/20 border-blue-500/40',
  green:  'from-emerald-500/20 to-teal-500/20 border-emerald-500/40',
  purple: 'from-purple-500/20 to-violet-500/20 border-purple-500/40',
};

// ─── Types ────────────────────────────────────────────────────────────────────

interface TicketType {
  id: string;
  name: string;
  price: number;
  count: number;
  benefits: string[];
  color: string;
  isEnabled: boolean;
}

interface FormState {
  title: string;
  description: string;
  category: string;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  timezone: string;
  locationType: 'IN_PERSON' | 'VIRTUAL' | 'HYBRID';
  address: string;
  city: string;
  /** ISO state code, e.g. "TG" — converted to the full state name on submit. */
  state: string;
  /** ISO country code, e.g. "IN" — converted to the full country name on submit. */
  country: string;
  pincode: string;
  latitude: number | null;
  longitude: number | null;
  placeId: string;
  meetingUrl: string;
  coverImage: string;
  theme: string;
  useTicketTypes: boolean;
  capacity: number;
  isPaid: boolean;
  ticketPrice: string;
  ticketTypes: TicketType[];
  requiresApproval: boolean;
  waitlistEnabled: boolean;
  visibility: 'PUBLIC' | 'PRIVATE' | 'UNLISTED';
  tags: string;
  slug: string;
  communityId: string;
  organizerName: string;
  organizerCompany: string;
}

// ─── Component ────────────────────────────────────────────────────────────────

const BECOME_ORGANIZER_STEPS = [
  'Click "Become an organizer" below',
  'Optionally add your company or event brand name',
  "You're upgraded instantly — no approval or waiting period",
  'You land right back here, ready to create your first event',
];

const CreateEventPage = () => {
  const navigate = useNavigate();
  // Edit mode: this same form powers `/organizer/events/:id/edit`. When an id is
  // present we load the event, pre-fill the form once, and submit via updateEvent.
  const { id: editEventId } = useParams<{ id: string }>();
  const isEdit = !!editEventId;
  const { data: editEvent } = useEvent(editEventId ?? '');
  const createMutation = useCreateEvent();
  const updateMutation = useUpdateEvent();
  const requestOrgMutation = useRequestOrganizer();
  const { data: myCommunities } = useMyCommunities();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const prefilledRef = useRef(false);
  const prefilledQuestionsRef = useRef(false);
  const prefilledSpeakersRef = useRef(false);

  const { data: editQuestions, isFetching: isFetchingQuestions } = useQuery({
    queryKey: ['events', 'questions', editEventId],
    queryFn: () => eventsService.listQuestions(editEventId!),
    select: (r) => r.data,
    enabled: isEdit && !!editEventId,
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const { data: editSpeakers, isFetching: isFetchingSpeakers } = useQuery({
    queryKey: ['events', 'speakers', editEventId],
    queryFn: () => eventsService.listSpeakers(editEventId!),
    select: (r) => r.data,
    enabled: isEdit && !!editEventId,
    staleTime: 0,
    refetchOnMount: 'always',
  });

  useEffect(() => {
    prefilledRef.current = false;
    prefilledQuestionsRef.current = false;
    prefilledSpeakersRef.current = false;
  }, [editEventId]);

  // Luma pattern: render the form for signed-out visitors too. The modal
  // overlays the page, so they can see what they're signing in for. Form
  // state persists across the auth round-trip because we don't unmount.
  const isAuthenticated = useAppStore((s) => s.isAuthenticated);
  const userRole = useAppStore((s) => s.user?.role);
  const [orgName, setOrgName] = useState('');

  // ─── Auth gate ───────────────────────────────────────────────────────────
  // All gate hooks live ABOVE the early returns below so hook order stays stable
  // regardless of auth/role state (Rules of Hooks).

  // Signed-out visitors first pick a path (organize vs attend), then sign in.
  const [gateStep, setGateStep] = useState<'choose' | 'organizer' | 'attendee' | null>(
    isAuthenticated ? null : 'choose'
  );
  useEffect(() => {
    setGateStep(isAuthenticated ? null : 'choose');
  }, [isAuthenticated]);

  // Organizer path: users who explicitly chose "Organize" carry a pending-upgrade
  // flag (set in SignInModal). The backend starts everyone as ATTENDEE, so we
  // auto-run the instant self-serve upgrade here instead of making them click the
  // manual "Become an organizer" card. Seeded from the flag at mount so the manual
  // card never flashes.
  const [autoUpgrading, setAutoUpgrading] = useState(
    () => typeof window !== 'undefined' && localStorage.getItem('fk-pending-organizer-upgrade') === '1'
  );
  useEffect(() => {
    if (!isAuthenticated) return;
    const pending = localStorage.getItem('fk-pending-organizer-upgrade') === '1';
    if (pending && userRole === 'attendee') {
      localStorage.removeItem('fk-pending-organizer-upgrade');
      setAutoUpgrading(true);
      requestOrgMutation.mutate('', { onError: () => setAutoUpgrading(false) });
    } else if (userRole && userRole !== 'attendee') {
      // Already elevated (or admin) — drop any stale flag.
      localStorage.removeItem('fk-pending-organizer-upgrade');
      setAutoUpgrading(false);
    }
    // requestOrgMutation is stable from react-query; excluded to avoid re-runs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, userRole]);

  const [uploading, setUploading] = useState(false);
  const [imagePreview, setImagePreview] = useState<string>('');
  const [locationExpanded, setLocationExpanded] = useState(false);
  const [emailTemplates, setEmailTemplates] = useState<EventEmailTemplatesMap>({});
  // Open by default: description is required, so it shouldn't look optional.
  const [descExpanded, setDescExpanded] = useState(true);
  const [descPreview, setDescPreview] = useState(false);
  const descRef = useRef<HTMLTextAreaElement>(null);

  const applyDescFormat = (fn: (text: string, start: number, end: number) => TextEditResult) => {
    const el = descRef.current;
    const current = form.description;
    const start = el ? el.selectionStart : current.length;
    const end = el ? el.selectionEnd : current.length;
    const next = fn(current, start, end);
    setDescPreview(false);
    set('description', next.value);
    requestAnimationFrame(() => {
      const target = descRef.current;
      if (target) {
        target.focus();
        target.setSelectionRange(next.selectionStart, next.selectionEnd);
      }
    });
  };

  const [form, setForm] = useState<FormState>({
    title: '',
    description: '',
    category: '',
    startDate: '',
    startTime: '19:00',
    endDate: '',
    endTime: '20:00',
    timezone: 'Asia/Kolkata',
    locationType: 'IN_PERSON',
    address: '',
    city: '',
    state: '',
    country: '',
    pincode: '',
    latitude: null,
    longitude: null,
    placeId: '',
    meetingUrl: '',
    coverImage: '',
    theme: 'indigo',
    useTicketTypes: false,
    capacity: 100,
    isPaid: false,
    ticketPrice: '',
    ticketTypes: DEFAULT_TICKET_TYPES,
    requiresApproval: false,
    waitlistEnabled: true,
    visibility: 'PUBLIC',
    tags: '',
    slug: '',
    communityId: '',
    organizerName: '',
    organizerCompany: '',
  });

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  // ── Custom Registration Questions (Google-Forms-style) ─────────────────────
  interface DraftQuestion {
    id: string;
    persistedId?: string;
    prompt: string;
    type: EventQuestionType;
    options: string[];
    required: boolean;
  }
  const [customQuestions, setCustomQuestions] = useState<DraftQuestion[]>([]);

  const addQuestion = () =>
    setCustomQuestions((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        prompt: '',
        type: 'TEXT',
        options: ['Option 1', 'Option 2'],
        required: false,
      },
    ]);

  const updateQuestion = (qId: string, patch: Partial<DraftQuestion>) =>
    setCustomQuestions((prev) => prev.map((q) => (q.id === qId ? { ...q, ...patch } : q)));

  const removeQuestion = (qId: string) =>
    setCustomQuestions((prev) => prev.filter((q) => q.id !== qId));

  const addQuestionOption = (qId: string) =>
    setCustomQuestions((prev) =>
      prev.map((q) =>
        q.id === qId ? { ...q, options: [...q.options, `Option ${q.options.length + 1}`] } : q
      )
    );

  const updateQuestionOption = (qId: string, idx: number, value: string) =>
    setCustomQuestions((prev) =>
      prev.map((q) =>
        q.id === qId
          ? { ...q, options: q.options.map((opt, i) => (i === idx ? value : opt)) }
          : q
      )
    );

  const removeQuestionOption = (qId: string, idx: number) =>
    setCustomQuestions((prev) =>
      prev.map((q) =>
        q.id === qId && q.options.length > 1
          ? { ...q, options: q.options.filter((_, i) => i !== idx) }
          : q
      )
    );

  // ── Event Speakers (optional) ──────────────────────────────────────────────
  interface DraftSpeaker {
    id: string;
    persistedId?: string;
    name: string;
    title: string;
    company: string;
    bio: string;
  }
  const [speakers, setSpeakers] = useState<DraftSpeaker[]>([]);

  const addSpeaker = () =>
    setSpeakers((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: '',
        title: '',
        company: '',
        bio: '',
      },
    ]);

  const updateSpeaker = (sId: string, patch: Partial<DraftSpeaker>) =>
    setSpeakers((prev) => prev.map((s) => (s.id === sId ? { ...s, ...patch } : s)));

  const removeSpeaker = (sId: string) =>
    setSpeakers((prev) => prev.filter((s) => s.id !== sId));

  // ── Payout gate ─────────────────────────────────────────────────────────────
  // Warn organizers who are selling paid tickets but have no verified payout
  // account — otherwise their ticket revenue sits held until they onboard.
  const isPaidEvent =
    (!form.useTicketTypes && form.isPaid && Number(form.ticketPrice) > 0) ||
    (form.useTicketTypes && form.ticketTypes.some((t) => (t.isEnabled ?? true) && Number(t.price) > 0));
  const { data: payoutData } = useQuery({
    queryKey: ['organizer', 'payouts', 'account'],
    queryFn: () => payoutsService.getRouteAccount(),
    select: (r) => r.data,
    enabled: isAuthenticated && (userRole === 'organizer' || userRole === 'admin'),
    staleTime: 5 * 60_000,
  });
  const payoutReady = payoutData?.account?.razorpayAccountStatus === 'activated';

  // ── Location cascade: country → state → city ────────────────────────────────
  // The geo dataset (7.7 MB of cities) loads as a separate async chunk on first
  // use, so these resolve asynchronously rather than synchronously in render.
  const [countryOptions, setCountryOptions] = useState<GeoOption[]>([]);
  const [stateOptions, setStateOptions] = useState<GeoOption[]>([]);
  const [cityOptions, setCityOptions] = useState<GeoOption[]>([]);

  useEffect(() => {
    getCountryOptions().then(setCountryOptions);
  }, []);
  useEffect(() => {
    if (!form.country) return setStateOptions([]);
    let active = true;
    getStateOptions(form.country).then((o) => active && setStateOptions(o));
    return () => {
      active = false;
    };
  }, [form.country]);
  useEffect(() => {
    if (!form.country || !form.state) return setCityOptions([]);
    let active = true;
    getCityOptions(form.country, form.state).then((o) => active && setCityOptions(o));
    return () => {
      active = false;
    };
  }, [form.country, form.state]);

  // ── Edit mode: pre-fill the form from the loaded event (once) ────────────────
  // Country/state are stored as full names but the pickers key on ISO codes, so
  // we reverse-map name → code. The values round-trip exactly because they were
  // saved from this same geo dataset, so an exact name match always resolves.
  useEffect(() => {
    if (!isEdit || !editEvent || prefilledRef.current) return;
    prefilledRef.current = true;
    const ev = editEvent as typeof editEvent & { timezone?: string; communityId?: string };
    const sd = new Date(ev.startDate);
    const ed = new Date(ev.endDate);
    const pad = (n: number) => String(n).padStart(2, '0');
    const dateStr = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const timeStr = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    const tiers = ev.ticketTypes ?? [];

    (async () => {
      let country = '';
      let state = '';
      if (ev.country) {
        const countries = await getCountryOptions();
        country = countries.find((c) => c.name === ev.country)?.code ?? '';
        if (country && ev.state) {
          const states = await getStateOptions(country);
          state = states.find((s) => s.name === ev.state)?.code ?? '';
        }
      }
      setForm((f) => ({
        ...f,
        title: ev.title ?? '',
        description: ev.description ?? '',
        category: ev.category ?? '',
        startDate: dateStr(sd),
        startTime: timeStr(sd),
        endDate: dateStr(ed),
        endTime: timeStr(ed),
        timezone: ev.timezone ?? f.timezone,
        locationType: ev.locationType,
        address: ev.address ?? '',
        city: ev.city ?? '',
        state,
        country,
        pincode: ev.pincode ?? '',
        latitude: ev.latitude ?? null,
        longitude: ev.longitude ?? null,
        placeId: ev.placeId ?? '',
        meetingUrl: ev.meetingUrl ?? '',
        coverImage: ev.coverImage ?? '',
        theme: ev.theme ?? f.theme,
        useTicketTypes: tiers.length > 0,
        capacity: ev.capacity ?? f.capacity,
        isPaid: (!!ev.ticketPrice && Number(ev.ticketPrice) > 0) || tiers.some((t) => (t.isEnabled ?? true) && Number(t.price) > 0),
        ticketPrice: ev.ticketPrice ? String(ev.ticketPrice) : '',
        ticketTypes: tiers.length > 0
          ? tiers.map((t) => ({
              id: t.id,
              name: t.name,
              price: t.price,
              count: t.count,
              benefits: t.benefits ?? [],
              color: (t as { color?: string }).color ?? 'blue',
              isEnabled: t.isEnabled ?? true,
            }))
          : f.ticketTypes,
        requiresApproval: ev.requiresApproval ?? false,
        waitlistEnabled: ev.waitlistEnabled ?? true,
        visibility: ev.visibility ?? 'PUBLIC',
        tags: (ev.tags ?? []).join(', '),
        slug: ev.slug ?? '',
        communityId: ev.communityId ?? '',
        organizerName: ev.organizerName ?? '',
        organizerCompany: ev.organizerCompany ?? '',
      }));
      if (ev.coverImage) setImagePreview(ev.coverImage);
      if (ev.emailTemplates && typeof ev.emailTemplates === 'object') {
        setEmailTemplates(ev.emailTemplates);
      }
    })();
  }, [isEdit, editEvent]);

  useEffect(() => {
    if (!isEdit || !editQuestions || isFetchingQuestions || prefilledQuestionsRef.current) return;
    prefilledQuestionsRef.current = true;
    setCustomQuestions(
      editQuestions.map((q) => ({
        id: q.id,
        persistedId: q.id,
        prompt: q.prompt,
        type: q.type,
        options: Array.isArray(q.options) && q.options.length > 0 ? q.options : ['Option 1', 'Option 2'],
        required: q.required,
      }))
    );
  }, [isEdit, editQuestions, isFetchingQuestions]);

  useEffect(() => {
    if (!isEdit || !editSpeakers || isFetchingSpeakers || prefilledSpeakersRef.current) return;
    prefilledSpeakersRef.current = true;
    setSpeakers(
      editSpeakers.map((s) => ({
        id: s.id,
        persistedId: s.id,
        name: s.name,
        title: s.title ?? '',
        company: s.company ?? '',
        bio: s.bio ?? '',
      }))
    );
  }, [isEdit, editSpeakers, isFetchingSpeakers]);

  // Must run before the early returns below (Rules of Hooks): it used to be
  // called further down, after them, so some renders skipped it.
  const { resolvedTheme } = useTheme();

  // ─── Role guards ───────────────────────────────────────────────────────────
  // Kept below all hooks so hook order stays stable across renders (Rules of Hooks).

  // Admins manage events via /admin — bounce them to their dashboard.
  if (isAuthenticated && userRole === 'admin') {
    return <Navigate to="/admin/dashboard" replace />;
  }

  // Published (or cancelled) events cannot be edited — redirect back to the
  // event overview so even a direct URL visit (/edit) is blocked.
  if (isEdit && editEvent && editEvent.status !== 'DRAFT') {
    return <Navigate to={`/organizer/events/${editEventId}`} replace />;
  }

  // Attendees can't create events — offer the instant self-serve upgrade instead
  // of silently bouncing them away. Once the mutation flips their role, this same
  // component re-renders past this guard and shows the real form, no navigation needed.
  if (isAuthenticated && userRole === 'attendee') {
    // Organizer path: instant self-serve upgrade is running — show a brief
    // loading state instead of the manual card.
    if (autoUpgrading) {
      return (
        <PortalLayout>
          <div className="max-w-md mx-auto py-8 md:py-12">
            <Surface className="text-center space-y-4 py-10">
              <Loader2 className="mx-auto h-8 w-8 animate-spin text-primary" />
              <div>
                <h1 className="text-lg font-semibold text-foreground">Setting up your organizer account…</h1>
                <p className="mt-1 text-sm text-muted-foreground">This only takes a moment.</p>
              </div>
            </Surface>
          </div>
        </PortalLayout>
      );
    }
    return (
      <PortalLayout>
        <div className="max-w-md mx-auto py-8 md:py-12">
          <Surface className="text-center space-y-5">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-primary/10">
              <Building2 className="w-7 h-7 text-primary" />
            </div>
            <div>
              <h1 className="text-xl font-semibold text-foreground">Only organizers can create events</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                Upgrade your account to start hosting — it's instant and free.
              </p>
            </div>

            <div className="text-left space-y-3 rounded-xl border border-border bg-muted/20 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                How to become an organizer
              </p>
              {BECOME_ORGANIZER_STEPS.map((step, i) => (
                <div key={step} className="flex items-start gap-3">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[11px] font-semibold text-primary">
                    {i + 1}
                  </span>
                  <p className="text-sm text-foreground">{step}</p>
                </div>
              ))}
            </div>

            <div className="space-y-1 text-left">
              <Label htmlFor="orgName">Organization name (optional)</Label>
              <Input
                id="orgName"
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                placeholder="e.g. Acme Events"
              />
            </div>

            <Button
              className="w-full"
              onClick={() =>
                requestOrgMutation.mutate(orgName, {
                  onSuccess: () => toast.success("You're an organizer now. Let's create your event!"),
                })
              }
              disabled={requestOrgMutation.isPending}
            >
              {requestOrgMutation.isPending ? 'Upgrading…' : 'Become an organizer'}
            </Button>
            <Button variant="ghost" className="w-full" onClick={() => navigate('/dashboard')}>
              Maybe later
            </Button>
          </Surface>
        </div>
      </PortalLayout>
    );
  }

  // ── Ticket allocation ─────────────────────────────────────────────────────

  const allocateTicketSeats = (totalCapacity: number, currentTypes: TicketType[]) => {
    const cap = Math.max(0, Math.floor(totalCapacity));
    const premiumCount = Math.floor(cap * 0.1);
    const silverCount = Math.floor(cap * 0.3);
    const basicCount = Math.max(0, cap - premiumCount - silverCount);

    const counts: Record<string, number> = {
      premium: premiumCount,
      silver: silverCount,
      basic: basicCount,
    };

    return currentTypes.map((t) => ({
      ...t,
      count: counts[t.id] ?? t.count,
    }));
  };

  const toISO = (date: string, time: string) =>
    date ? new Date(`${date}T${time}:00`).toISOString() : '';

  // ── Image upload ──────────────────────────────────────────────────────────

  const handleFileSelect = async (file: File) => {
    if (!file.type.startsWith('image/')) { toast.error('Please select an image file'); return; }
    if (file.size > 5 * 1024 * 1024) { toast.error('Image must be under 5MB'); return; }

    // Show local preview immediately
    const localUrl = URL.createObjectURL(file);
    setImagePreview(localUrl);

    // Upload to backend
    setUploading(true);
    try {
      const res = await apiUpload<{ data: { url: string } }>('/media/upload', file);
      set('coverImage', res.data.url);
      toast.success('Image uploaded');
    } catch {
      // Keep local preview, store data URL as fallback
      const reader = new FileReader();
      reader.onload = (e) => {
        const dataUrl = e.target?.result as string;
        set('coverImage', dataUrl);
      };
      reader.readAsDataURL(file);
      toast.error('Upload failed, image will be embedded as data URL');
    } finally {
      setUploading(false);
    }
  };

  // ── Ticket type helpers ───────────────────────────────────────────────────

  const updateTicket = (id: string, patch: Partial<TicketType>) =>
    setForm((prev) => ({
      ...prev,
      ticketTypes: prev.ticketTypes.map((t) =>
        t.id === id ? { ...t, ...patch } : t
      ),
    }));

  const addBenefit = (id: string) =>
    updateTicket(id, { benefits: [...(form.ticketTypes.find((t) => t.id === id)?.benefits ?? []), ''] });

  const updateBenefit = (ticketId: string, idx: number, val: string) =>
    updateTicket(ticketId, {
      benefits: (form.ticketTypes.find((t) => t.id === ticketId)?.benefits ?? []).map((b, i) => i === idx ? val : b),
    });

  const removeBenefit = (ticketId: string, idx: number) =>
    updateTicket(ticketId, {
      benefits: (form.ticketTypes.find((t) => t.id === ticketId)?.benefits ?? []).filter((_, i) => i !== idx),
    });

  const handleTicketCountChange = (id: string, newCount: number) => {
    updateTicket(id, { count: Math.max(0, newCount) });
  };

  // Capacity tracking for multi-tier mode
  const usedCapacity = form.ticketTypes.filter((t) => t.isEnabled).reduce((s, t) => s + t.count, 0);
  const remainingCapacity = form.capacity - usedCapacity;

  // ── Submit ────────────────────────────────────────────────────────────────

  const handleSubmit = async () => {
    // Auth gate: if the visitor isn't signed in, prompt sign-in instead of
    // hitting the API. Their form state stays intact behind the modal, so
    // they can submit immediately after signing in.
    if (!isAuthenticated) {
      // Open the organizer sign-in gate (the create form is an organizer intent).
      // Their form state stays intact behind the modal.
      setGateStep('organizer');
      return;
    }

    if (!form.title || form.title.trim().length < 3) {
      toast.error('Event name must be at least 3 characters.');
      return;
    }

    // Backend requires a description (min 10 chars) — enforce it here too so the
    // user gets a clear message instead of a server-side validation error.
    if (!form.description || stripDescriptionFormatting(form.description).trim().length < 10) {
      toast.error('Description must be at least 10 characters.');
      return;
    }

    if (!form.category) {
      toast.error('Please pick a category.');
      return;
    }

    if (!form.country || !form.state || !form.city || !form.address) {
      toast.error('Please complete the event location: country, state, city, and address.');
      return;
    }

    if (!form.pincode.trim()) {
      toast.error('Pincode is required.');
      return;
    }

    const startISO = toISO(form.startDate, form.startTime);
    const endISO   = toISO(form.endDate, form.endTime);

    if (!startISO) { toast.error('Please set a start date.'); return; }
    if (!endISO)   { toast.error('Please set an end date.'); return; }

    const startDt = new Date(startISO);
    const endDt   = new Date(endISO);

    // Only new events must start in the future — an event being edited may
    // already have started (or ended), and blocking that would make it uneditable.
    if (!isEdit && startDt <= new Date()) { toast.error('Start date must be in the future.'); return; }
    if (endDt <= startDt)     { toast.error('End date must be after the start date.'); return; }

    if (form.useTicketTypes && usedCapacity > form.capacity) {
      toast.error('Ticket tier seats exceed total capacity.');
      return;
    }

    if (!form.useTicketTypes && form.isPaid && !(Number(form.ticketPrice) > 0)) {
      toast.error('Please enter a ticket price.');
      return;
    }

    const meetingUrl = form.locationType !== 'IN_PERSON' ? (form.meetingUrl || undefined) : undefined;
    const activeTickets = form.useTicketTypes ? form.ticketTypes.filter((t) => t.isEnabled) : undefined;

    const filledQuestions = customQuestions.filter((q) => q.prompt.trim().length > 0);
    for (const q of filledQuestions) {
      if (q.type === 'MULTIPLE_CHOICE' || q.type === 'SELECT') {
        const validOpts = q.options.map((o) => o.trim()).filter(Boolean);
        if (validOpts.length < 2) {
          toast.error(`Multiple-choice question "${q.prompt.trim()}" needs at least 2 options.`);
          return;
        }
      }
    }
    const questionsPayload = filledQuestions.map((q, idx) => ({
      ...(q.persistedId ? { id: q.persistedId } : {}),
      prompt: q.prompt.trim(),
      type: q.type,
      options:
        q.type === 'MULTIPLE_CHOICE' || q.type === 'SELECT'
          ? q.options.map((o) => o.trim()).filter(Boolean)
          : q.type === 'YES_NO'
            ? ['Yes', 'No']
            : undefined,
      required: q.required,
      position: idx,
    }));

    const incompleteSpeaker = speakers.find(
      (s) => !s.name.trim() && (s.title.trim() || s.company.trim() || s.bio.trim())
    );
    if (incompleteSpeaker) {
      toast.error('Please enter a name for each speaker or remove the empty entry.');
      return;
    }
    const speakersPayload = speakers
      .filter((s) => s.name.trim().length > 0)
      .map((s, idx) => ({
        ...(s.persistedId ? { id: s.persistedId } : {}),
        name: s.name.trim(),
        title: s.title.trim() || undefined,
        company: s.company.trim() || undefined,
        bio: s.bio.trim() || undefined,
        position: idx,
      }));

    const payload = {
      title: form.title,
      description: form.description,
      category: form.category,
      startDate: startISO,
      endDate: endISO,
      type: form.locationType,
      location: {
        address: form.address,
        city: form.city,
        state: stateOptions.find((s) => s.code === form.state)?.name ?? form.state,
        country: countryOptions.find((c) => c.code === form.country)?.name ?? form.country,
        pincode: form.pincode.trim(),
        meetingUrl,
        latitude: form.latitude ?? undefined,
        longitude: form.longitude ?? undefined,
        placeId: form.placeId || undefined,
      },
      coverImage: form.coverImage || undefined,
      theme: form.theme,
      timezone: form.timezone,
      capacity: form.capacity,
      ticketPrice: (!form.useTicketTypes && form.isPaid && form.ticketPrice)
        ? Number(form.ticketPrice)
        : (isEdit ? null : undefined),
      ticketTypes: activeTickets ?? (isEdit ? null : undefined),
      requiresApproval: form.requiresApproval,
      waitlistEnabled: form.waitlistEnabled,
      visibility: form.visibility,
      tags: form.tags ? form.tags.split(',').map((t) => t.trim()).filter(Boolean) : [],
      slug: form.slug || undefined,
      communityId: form.communityId || (isEdit ? null : undefined),
      organizerName: form.organizerName.trim() || (isEdit ? null : undefined),
      organizerCompany: form.organizerCompany.trim() || (isEdit ? null : undefined),
      questions: isEdit
        ? (prefilledQuestionsRef.current ? questionsPayload : undefined)
        : (questionsPayload.length > 0 ? questionsPayload : undefined),
      speakers: isEdit
        ? (prefilledSpeakersRef.current ? speakersPayload : undefined)
        : (speakersPayload.length > 0 ? speakersPayload : undefined),
      emailTemplates: (() => {
        const cleaned: EventEmailTemplatesMap = {};
        for (const [k, v] of Object.entries(emailTemplates)) {
          if (v && v.subject.trim() && v.body.trim()) {
            cleaned[k as keyof EventEmailTemplatesMap] = {
              subject: v.subject.trim(),
              body: v.body.trim(),
              enabled: v.enabled !== false,
            };
          }
        }
        if (Object.keys(cleaned).length > 0) return cleaned;
        return isEdit ? null : undefined;
      })(),
    };

    try {
      if (isEdit && editEventId) {
        await updateMutation.mutateAsync({ id: editEventId, payload });
        navigate(`/organizer/events/${editEventId}`);
      } else {
        const res = await createMutation.mutateAsync(payload);
        navigate(`/organizer/events/${(res as { data: { id: string } }).data.id}`);
      }
    } catch {
      // Error is already shown by the mutation's onError toast
    }
  };

  // The button stays clickable; handleSubmit toasts the specific error for any
  // missing/invalid field (name, description, category, dates, ticket math) so
  // users always learn what to fix instead of facing a dead disabled button.

  // Inline hint under the submit button — surfaces what's still required so
  // users can see what's left before they even click.
  const missingHints: string[] = [];
  if (form.title.trim().length < 3) missingHints.push('Event name (3+ chars)');
  if (form.description.trim().length < 10) missingHints.push('Description (10+ chars)');
  if (!form.category) missingHints.push('Category');
  if (!form.startDate) missingHints.push('Start date');
  if (!form.endDate) missingHints.push('End date');

  // ── Theme randomizer ──────────────────────────────────────────────────────

  const randomizeTheme = () => {
    const idx = Math.floor(Math.random() * THEME_IDS.length);
    set('theme', THEME_IDS[idx]);
  };

  // ─────────────────────────────────────────────────────────────────────────

  const isDark = resolvedTheme !== 'light';
  const activeTheme = EVENT_THEMES[form.theme] ?? EVENT_THEMES.indigo;

  return (
    <OrganizerLayout>
      <div
        className={`min-h-screen -m-4 md:-m-8 p-4 md:p-8 antialiased transition-colors duration-500 relative ${
          isDark ? 'text-[#ECECEC]' : 'text-neutral-900'
        }`}
        style={{
          background: isDark
            ? `radial-gradient(ellipse 80% 50% at 50% -10%, ${activeTheme.accent}26 0%, transparent 65%)`
            : undefined,
        }}
      >
        <div className="max-w-[960px] mx-auto pb-16 relative z-10">

          {isEdit && (
            <div className="mb-6">
              <h1 className={`text-2xl font-semibold tracking-tight ${isDark ? 'text-white' : 'text-neutral-900'}`}>Edit Event</h1>
              <p className={`text-sm mt-1 ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                Update the details below and save your changes.
              </p>
            </div>
          )}

          {/* ── Two-column grid ────────────────────────────────────────────── */}
          <div className="grid grid-cols-1 lg:grid-cols-[340px,1fr] gap-8 items-start">

            {/* ── LEFT: Cover picker + Theme (sticky on wide screens, so it stays in view) */}
            <div className="space-y-4 lg:sticky lg:top-6">

              {/* Cover image preview & picker */}
              {(!imagePreview && !form.coverImage) ? (
                <div
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const file = e.dataTransfer.files[0];
                    if (file) void handleFileSelect(file);
                  }}
                  className={`group relative w-full aspect-square rounded-[14px] shadow-sm flex flex-col items-center justify-center cursor-pointer transition-all overflow-hidden ${
                    isDark
                      ? 'bg-[#2a2a2d]/80 border border-white/10 hover:border-white/20'
                      : 'bg-white border border-neutral-200/80 hover:border-neutral-300 shadow-md'
                  }`}
                  style={{ background: activeTheme.bannerGradient }}
                >
                  {uploading ? (
                    <div className="flex flex-col items-center gap-2.5 py-12">
                      <div className="w-8 h-8 border-2 border-white/90 border-t-transparent rounded-full animate-spin" />
                      <p className="text-xs font-medium text-white/80">Uploading image...</p>
                    </div>
                  ) : (
                    <>
                      <div className="w-12 h-12 rounded-full bg-white/15 backdrop-blur-sm flex items-center justify-center text-white mb-2 group-hover:scale-105 transition-transform">
                        <Upload className="w-5 h-5" />
                      </div>
                      <p className="text-sm font-medium text-white drop-shadow-sm">Add Event Cover</p>
                      <p className="text-[11px] text-white/80 mt-0.5">JPG, PNG, WEBP · up to 5MB</p>
                      {/* Bottom-right corner trigger pill */}
                      <div className="absolute bottom-3 right-3">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/40 hover:bg-black/60 backdrop-blur-sm text-[11px] font-medium text-white/90 border border-white/10">
                          <Upload className="w-3 h-3" /> Upload
                        </span>
                      </div>
                    </>
                  )}
                </div>
              ) : (
                <div
                  onClick={() => fileInputRef.current?.click()}
                  className="group relative flex justify-center cursor-pointer my-2"
                >
                  <img
                    src={imagePreview || form.coverImage}
                    alt="Cover preview"
                    className="max-h-[380px] sm:max-h-[420px] max-w-full w-auto h-auto object-contain block mx-auto"
                    style={{ maxHeight: '400px', maxWidth: '100%', width: 'auto', height: 'auto', display: 'block' }}
                  />
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); set('coverImage', ''); setImagePreview(''); }}
                    className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/60 hover:bg-black/85 text-white/80 hover:text-white flex items-center justify-center transition-colors z-10 shadow-sm"
                    title="Remove image"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                  <div className="absolute bottom-2 right-2 z-10">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/70 hover:bg-black/90 backdrop-blur-md text-xs font-medium text-white border border-white/10 transition-all shadow-sm">
                      <Upload className="w-3.5 h-3.5" /> Change
                    </span>
                  </div>
                </div>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleFileSelect(f); }}
              />

              {/* Theme selector card */}
              <div
                className="p-3.5 rounded-[14px] flex items-center justify-between gap-3 premium-glass-card"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className="w-7 h-7 rounded-lg border border-black/10 shrink-0 shadow-sm"
                    style={{ background: activeTheme.bannerGradient }}
                  />
                  <div className="min-w-0">
                    <span className={`text-[11px] uppercase tracking-wider block font-medium ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                      Theme
                    </span>
                    <span className={`text-sm font-medium truncate block ${isDark ? 'text-white' : 'text-neutral-900'}`}>
                      {activeTheme.label}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium premium-glass-chip focus:outline-none"
                      >
                        <span>Change</span>
                        <ChevronDown className="w-3.5 h-3.5 opacity-60" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="end"
                      className={`w-56 p-2 rounded-xl shadow-2xl z-50 backdrop-blur-xl ${
                        isDark
                          ? 'border border-white/15 bg-[#252528] text-neutral-100'
                          : 'border border-neutral-200 bg-white text-neutral-900'
                      }`}
                    >
                      <div className={`text-[11px] font-semibold px-2 py-1 uppercase tracking-wider ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                        Available Themes
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 mt-1 max-h-60 overflow-y-auto">
                        {THEME_IDS.map((id) => {
                          const theme = EVENT_THEMES[id];
                          const isActive = form.theme === id;
                          return (
                            <DropdownMenuItem
                              key={id}
                              onClick={() => set('theme', id)}
                              className={`flex items-center gap-2 p-1.5 rounded-lg cursor-pointer transition-colors ${
                                isActive
                                  ? (isDark ? 'bg-white/15 text-white font-medium' : 'bg-neutral-100 text-neutral-950 font-semibold')
                                  : (isDark ? 'text-neutral-300 hover:bg-white/5' : 'text-neutral-700 hover:bg-neutral-100')
                              }`}
                            >
                              <div
                                className="w-4 h-4 rounded-full border border-black/10 shrink-0"
                                style={{ background: theme.bannerGradient }}
                              />
                              <span className="text-xs truncate">{theme.label}</span>
                              {isActive && <Check className="w-3.5 h-3.5 ml-auto text-primary" />}
                            </DropdownMenuItem>
                          );
                        })}
                      </div>
                    </DropdownMenuContent>
                  </DropdownMenu>

                  <button
                    type="button"
                    onClick={randomizeTheme}
                    className="p-1.5 rounded-lg premium-glass-chip"
                    title="Randomize Theme"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

            </div>

            {/* ── RIGHT: Event Details ─────────────────────────────────────── */}
            <div className="space-y-4">

              {/* Top row: Calendar dropdown + Visibility toggle */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-xs font-medium premium-glass-chip focus:outline-none max-w-full min-w-0"
                    >
                      <Calendar className={`w-3.5 h-3.5 shrink-0 ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`} />
                      <span className="truncate">
                        {form.communityId && myCommunities?.find((c) => c.id === form.communityId)
                          ? `${myCommunities.find((c) => c.id === form.communityId)?.name} Calendar`
                          : 'Personal Calendar'}
                      </span>
                      <ChevronDown className="w-3.5 h-3.5 opacity-60" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="start"
                    className={`w-64 p-2 rounded-xl shadow-2xl z-50 backdrop-blur-xl ${
                      isDark
                        ? 'border border-white/15 bg-[#252528] text-neutral-100'
                        : 'border border-neutral-200 bg-white text-neutral-900'
                    }`}
                  >
                    <div className={`text-[11px] font-semibold px-2 py-1 uppercase tracking-wider ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                      Select Calendar
                    </div>
                    <DropdownMenuItem
                      onClick={() => set('communityId', '')}
                      className={`flex items-center justify-between p-2 rounded-lg cursor-pointer transition-colors ${
                        !form.communityId
                          ? (isDark ? 'bg-white/15 text-white font-medium' : 'bg-neutral-100 text-neutral-950 font-semibold')
                          : (isDark ? 'text-neutral-300 hover:bg-white/5' : 'text-neutral-700 hover:bg-neutral-100')
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Calendar className="w-3.5 h-3.5 shrink-0 opacity-70" />
                        <span className="text-xs truncate">Personal Calendar</span>
                      </div>
                      {!form.communityId && <Check className="w-3.5 h-3.5 text-primary shrink-0" />}
                    </DropdownMenuItem>

                    {(myCommunities ?? []).length > 0 && (
                      <>
                        <div className={`text-[10px] font-semibold px-2 pt-2 pb-1 uppercase tracking-wider ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                          Communities
                        </div>
                        {myCommunities!.map((c) => {
                          const isActive = form.communityId === c.id;
                          return (
                            <DropdownMenuItem
                              key={c.id}
                              onClick={() => set('communityId', c.id)}
                              className={`flex items-center justify-between p-2 rounded-lg cursor-pointer transition-colors ${
                                isActive
                                  ? (isDark ? 'bg-white/15 text-white font-medium' : 'bg-neutral-100 text-neutral-950 font-semibold')
                                  : (isDark ? 'text-neutral-300 hover:bg-white/5' : 'text-neutral-700 hover:bg-neutral-100')
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <Building2 className="w-3.5 h-3.5 shrink-0 opacity-70" />
                                <span className="text-xs truncate">{c.name} Calendar</span>
                              </div>
                              {isActive && <Check className="w-3.5 h-3.5 text-primary shrink-0" />}
                            </DropdownMenuItem>
                          );
                        })}
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-xs font-medium premium-glass-chip focus:outline-none"
                    >
                      {form.visibility === 'PRIVATE' ? (
                        <Sparkles className={`w-3.5 h-3.5 ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`} />
                      ) : (
                        <Globe className={`w-3.5 h-3.5 ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`} />
                      )}
                      <span>{form.visibility === 'PRIVATE' ? 'Private' : 'Public'}</span>
                      <ChevronDown className="w-3.5 h-3.5 opacity-60" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    className={`w-72 p-2 rounded-xl shadow-2xl z-50 backdrop-blur-xl ${
                      isDark
                        ? 'border border-white/15 bg-[#252528] text-neutral-100'
                        : 'border border-neutral-200 bg-white text-neutral-900'
                    }`}
                  >
                    <DropdownMenuItem
                      onClick={() => set('visibility', 'PUBLIC')}
                      className={`flex items-start gap-2.5 p-2 rounded-lg cursor-pointer transition-colors ${
                        form.visibility === 'PUBLIC'
                          ? (isDark ? 'bg-white/15 text-white' : 'bg-neutral-100 text-neutral-950 font-semibold')
                          : (isDark ? 'text-neutral-300 hover:bg-white/5' : 'text-neutral-700 hover:bg-neutral-100')
                      }`}
                    >
                      <Globe className="w-4 h-4 mt-0.5 shrink-0 opacity-70" />
                      <div className="flex-1 min-w-0 pr-1">
                        <p className={`text-xs font-medium leading-tight ${isDark ? 'text-white' : 'text-neutral-900'}`}>Public</p>
                        <p className={`text-[11px] mt-0.5 leading-snug ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                          Shown on your calendar and discoverable by anyone.
                        </p>
                      </div>
                      {form.visibility === 'PUBLIC' && <Check className="w-4 h-4 text-primary shrink-0 mt-0.5" />}
                    </DropdownMenuItem>

                    <DropdownMenuItem
                      onClick={() => set('visibility', 'PRIVATE')}
                      className={`flex items-start gap-2.5 p-2 rounded-lg cursor-pointer mt-1 transition-colors ${
                        form.visibility === 'PRIVATE'
                          ? (isDark ? 'bg-white/15 text-white' : 'bg-neutral-100 text-neutral-950 font-semibold')
                          : (isDark ? 'text-neutral-300 hover:bg-white/5' : 'text-neutral-700 hover:bg-neutral-100')
                      }`}
                    >
                      <Sparkles className="w-4 h-4 mt-0.5 shrink-0 opacity-70" />
                      <div className="flex-1 min-w-0 pr-1">
                        <p className={`text-xs font-medium leading-tight ${isDark ? 'text-white' : 'text-neutral-900'}`}>Private</p>
                        <p className={`text-[11px] mt-0.5 leading-snug ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                          Unlisted. Only people with the link can register.
                        </p>
                      </div>
                      {form.visibility === 'PRIVATE' && <Check className="w-4 h-4 text-primary shrink-0 mt-0.5" />}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              {/* Event Name Card */}
              <div
                className="p-4 rounded-[14px] premium-glass-card"
              >
                <label htmlFor="event-title" className={`block text-xs font-medium mb-2 ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                  Event Name <span className="ml-1 text-red-500">*</span>
                </label>
                {/* Same boxed input style as the other fields (e.g. Category), bolder since it's the title. */}
                <input
                  id="event-title"
                  value={form.title}
                  onChange={(e) => set('title', e.target.value)}
                  placeholder="Enter event name..."
                  className={`w-full h-10 px-3 rounded-lg text-base sm:text-sm font-semibold transition-colors focus:outline-none focus:ring-1 focus:ring-primary ${
                    isDark
                      ? 'bg-black/20 border border-white/10 text-white placeholder:text-neutral-500 placeholder:font-normal'
                      : 'bg-neutral-50 border border-neutral-200 text-neutral-900 placeholder:text-neutral-400 placeholder:font-normal'
                  }`}
                />
              </div>

              {/* Community Card (optional) */}
              {(myCommunities?.length ?? 0) > 0 && (
                <div
                  className="p-4 rounded-[14px] space-y-1.5 premium-glass-card"
                >
                  <label htmlFor="event-community" className={`block text-xs font-medium ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                    Community (optional)
                  </label>
                  <Select
                    value={form.communityId || 'none'}
                    onValueChange={(val) => set('communityId', val === 'none' ? '' : val)}
                  >
                    <SelectTrigger
                      id="event-community"
                      className={`w-full h-10 px-3 text-sm rounded-xl focus:ring-1 focus:ring-primary ${
                        isDark
                          ? 'bg-white dark:bg-zinc-900/90 border border-neutral-200 dark:border-white/15 text-neutral-200'
                          : 'bg-white dark:bg-zinc-900/90 border border-neutral-200 dark:border-white/15 text-neutral-800'
                      }`}
                    >
                      <SelectValue placeholder="No community" />
                    </SelectTrigger>
                    <SelectContent
                      className={`rounded-xl shadow-2xl backdrop-blur-xl ${
                        isDark
                          ? 'border border-white/15 bg-[#252528] text-neutral-100'
                          : 'border border-neutral-200 bg-white text-neutral-900'
                      }`}
                    >
                      <SelectItem value="none">No community</SelectItem>
                      {myCommunities!.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {/* Date & Time Card */}
              <div
                className="p-4 rounded-[14px] space-y-3.5 premium-glass-card"
              >
                {/* Start */}
                <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center">
                  <div className="flex-1">
                    <span className={`text-[11px] block mb-1 font-medium ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                      Start Date <span className="ml-1 text-red-500">*</span>
                    </span>
                    <input
                      type="date"
                      value={form.startDate}
                      onChange={(e) => set('startDate', e.target.value)}
                      className="w-full h-10 px-3 rounded-xl text-base sm:text-sm premium-glass-chip focus:outline-none focus:ring-1 focus:ring-primary text-foreground [color-scheme:light] dark:[color-scheme:dark]"
                    />
                  </div>
                  <div className="w-full sm:w-32">
                    <span className={`text-[11px] block mb-1 font-medium ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                      Start Time <span className="ml-1 text-red-500">*</span>
                    </span>
                    <input
                      type="time"
                      value={form.startTime}
                      onChange={(e) => set('startTime', e.target.value)}
                      className="w-full h-10 px-3 rounded-xl text-base sm:text-sm premium-glass-chip focus:outline-none focus:ring-1 focus:ring-primary text-foreground [color-scheme:light] dark:[color-scheme:dark]"
                    />
                  </div>
                </div>

                {/* End */}
                <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center">
                  <div className="flex-1">
                    <span className={`text-[11px] block mb-1 font-medium ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                      End Date <span className="ml-1 text-red-500">*</span>
                    </span>
                    <input
                      type="date"
                      value={form.endDate}
                      onChange={(e) => set('endDate', e.target.value)}
                      className="w-full h-10 px-3 rounded-xl text-base sm:text-sm premium-glass-chip focus:outline-none focus:ring-1 focus:ring-primary text-foreground [color-scheme:light] dark:[color-scheme:dark]"
                    />
                  </div>
                  <div className="w-full sm:w-32">
                    <span className={`text-[11px] block mb-1 font-medium ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                      End Time <span className="ml-1 text-red-500">*</span>
                    </span>
                    <input
                      type="time"
                      value={form.endTime}
                      onChange={(e) => set('endTime', e.target.value)}
                      className="w-full h-10 px-3 rounded-xl text-base sm:text-sm premium-glass-chip focus:outline-none focus:ring-1 focus:ring-primary text-foreground [color-scheme:light] dark:[color-scheme:dark]"
                    />
                  </div>
                </div>

                {/* Timezone */}
                <div className="pt-1 flex items-center gap-2.5">
                  <Globe className={`w-4 h-4 shrink-0 ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`} />
                  <div className="flex-1">
                    <Select
                      value={form.timezone}
                      onValueChange={(val) => set('timezone', val)}
                    >
                      <SelectTrigger className="w-full h-9 px-3 text-xs rounded-xl">
                        <SelectValue placeholder="Select timezone…" />
                      </SelectTrigger>
                      <SelectContent className="max-h-60">
                        {TIMEZONES.map((tz) => (
                          <SelectItem key={tz.value} value={tz.value} className="text-xs">
                            {tz.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>

              {/* ── Where ── */}
              <p className={`pt-2 text-xs font-semibold uppercase tracking-wider ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                Where <span className="text-red-500">*</span>
              </p>

              {/* Location — expandable card */}
              <div
                className="p-4 rounded-[14px] premium-glass-card"
              >
                <button
                  type="button"
                  onClick={() => setLocationExpanded((v) => !v)}
                  className={`w-full flex items-center gap-2.5 text-sm text-left font-medium ${isDark ? 'text-neutral-200' : 'text-neutral-800'}`}
                >
                  <MapPin className={`w-4 h-4 shrink-0 ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`} />
                  <span className={form.address ? (isDark ? 'text-white' : 'text-neutral-900 font-medium') : (isDark ? 'text-neutral-400' : 'text-neutral-500')}>
                    {form.address ? form.address : 'Add Event Location - In Person'}
                  </span>
                  <span className={`ml-auto text-xs ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>{locationExpanded ? '▲' : '▼'}</span>
                </button>

                {locationExpanded && (
                  <div className={`mt-4 pt-3 space-y-3 ${isDark ? 'border-t border-white/10' : 'border-t border-neutral-150'}`}>
                    <div
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs ${
                        isDark ? 'bg-white/5 border border-white/10 text-neutral-300' : 'bg-neutral-100 border border-neutral-200 text-neutral-700'
                      }`}
                    >
                      <MapPin className="w-3.5 h-3.5 opacity-70" />
                      <span>In Person</span>
                    </div>

                    {/* Google Places search */}
                    <LocationPicker
                      latitude={form.latitude}
                      longitude={form.longitude}
                      placeId={form.placeId}
                      onPick={(loc: PickedLocation) =>
                        setForm((prev) => ({
                          ...prev,
                          address: loc.address || prev.address,
                          city: loc.city || prev.city,
                          state: loc.state || prev.state,
                          country: loc.country || prev.country,
                          pincode: loc.pincode || prev.pincode,
                          latitude: loc.latitude,
                          longitude: loc.longitude,
                          placeId: loc.placeId,
                        }))
                      }
                    />

                    {form.placeId && form.country && form.state && form.city ? (
                      <div className={`p-3 rounded-lg text-xs space-y-1 ${isDark ? 'bg-white dark:bg-zinc-900/90 border border-neutral-200 dark:border-white/15' : 'bg-white dark:bg-zinc-900/90 border border-neutral-200 dark:border-white/15'}`}>
                        <div className={isDark ? 'text-neutral-300' : 'text-neutral-700'}>
                          {[form.city, form.state, form.country].filter(Boolean).join(', ') || 'Location selected'}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              latitude: null,
                              longitude: null,
                              placeId: '',
                              country: '',
                              state: '',
                              city: '',
                            }))
                          }
                          className="text-primary hover:underline text-[11px]"
                        >
                          Change / enter manually
                        </button>
                      </div>
                    ) : (
                      <>
                        <p className={`text-[11px] ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>Or enter it manually:</p>

                        <Select
                          value={form.country}
                          onValueChange={(country) => {
                            setForm((prev) => ({ ...prev, country, state: '', city: '' }));
                          }}
                        >
                          <SelectTrigger className="w-full h-10 px-3 text-xs rounded-xl">
                            <SelectValue placeholder="Select country…" />
                          </SelectTrigger>
                          <SelectContent className="max-h-60">
                            {countryOptions.map((c) => (
                              <SelectItem key={c.code} value={c.code} className="text-xs">
                                {c.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>

                        <div className="grid grid-cols-2 gap-2">
                          <Select
                            value={form.state}
                            onValueChange={(state) => {
                              setForm((prev) => ({ ...prev, state, city: '' }));
                            }}
                            disabled={!form.country}
                          >
                            <SelectTrigger className="w-full h-10 px-3 text-xs rounded-xl">
                              <SelectValue placeholder="Select state…" />
                            </SelectTrigger>
                            <SelectContent className="max-h-60">
                              {stateOptions.map((s) => (
                                <SelectItem key={s.code} value={s.code} className="text-xs">
                                  {s.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>

                          {cityOptions.length > 0 ? (
                            <Select
                              value={form.city}
                              onValueChange={(city) => set('city', city)}
                              disabled={!form.state}
                            >
                              <SelectTrigger className="w-full h-10 px-3 text-xs rounded-xl">
                                <SelectValue placeholder="Select city…" />
                              </SelectTrigger>
                              <SelectContent className="max-h-60">
                                {cityOptions.map((c) => (
                                  <SelectItem key={c.code} value={c.code} className="text-xs">
                                    {c.name}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          ) : (
                            <input
                              value={form.city}
                              onChange={(e) => set('city', e.target.value)}
                              placeholder="City"
                              disabled={!form.state}
                              className="h-10 px-3 text-base sm:text-xs rounded-xl premium-glass-chip focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-40 text-foreground placeholder:text-muted-foreground"
                            />
                          )}
                        </div>
                      </>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div className="sm:col-span-2">
                        <input
                          value={form.address}
                          onChange={(e) => set('address', e.target.value)}
                          placeholder="Venue / local address *"
                          className="w-full h-10 px-3 text-base sm:text-xs rounded-xl premium-glass-chip focus:outline-none focus:ring-1 focus:ring-primary text-foreground placeholder:text-muted-foreground"
                        />
                      </div>
                      <div>
                        <input
                          value={form.pincode}
                          onChange={(e) => set('pincode', e.target.value)}
                          placeholder="Pincode *"
                          className="w-full h-10 px-3 text-base sm:text-xs rounded-xl premium-glass-chip focus:outline-none focus:ring-1 focus:ring-primary text-foreground placeholder:text-muted-foreground"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* ── About ── */}
              <p className={`pt-2 text-xs font-semibold uppercase tracking-wider ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                About <span className="text-red-500">*</span>
              </p>

              {/* Description — expandable card */}
              <div
                className="p-4 rounded-[14px] premium-glass-card"
              >
                <button
                  type="button"
                  onClick={() => setDescExpanded((v) => !v)}
                  className={`w-full flex items-center gap-2.5 text-sm text-left font-medium ${isDark ? 'text-neutral-200' : 'text-neutral-800'}`}
                >
                  <span className={`truncate ${form.description ? (isDark ? 'text-white' : 'text-neutral-900 font-medium') : (isDark ? 'text-neutral-400' : 'text-neutral-500')}`}>
                    {(() => {
                      const plain = stripDescriptionFormatting(form.description).replace(/\s+/g, ' ').trim();
                      return plain ? plain.slice(0, 60) + (plain.length > 60 ? '…' : '') : 'Add Description';
                    })()}
                  </span>
                  <span className={`ml-auto shrink-0 text-xs ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>{descExpanded ? '▲' : '▼'}</span>
                </button>
                {descExpanded && (
                  <div className="mt-3 space-y-2">
                    {/* Formatting Toolbar (Heading, Bold, Italic, Bullet List, Preview) */}
                    <div
                      className={`flex flex-wrap items-center justify-between gap-1.5 pb-2 border-b ${
                        isDark ? 'border-white/10' : 'border-neutral-200/80'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          aria-label="Heading 1"
                          title="Heading 1"
                          onClick={() => applyDescFormat((t, s, e) => applyLinePrefix(t, s, e, '# '))}
                          className={`h-7 px-2 inline-flex items-center gap-1 rounded-md text-xs font-semibold transition-colors ${
                            isDark
                              ? 'text-neutral-200 hover:bg-white/10 bg-white/5'
                              : 'text-neutral-700 hover:bg-neutral-200/70 bg-neutral-100'
                          }`}
                        >
                          <Heading1 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label="Heading 2"
                          title="Heading 2"
                          onClick={() => applyDescFormat((t, s, e) => applyLinePrefix(t, s, e, '## '))}
                          className={`h-7 px-2 inline-flex items-center gap-1 rounded-md text-xs font-semibold transition-colors ${
                            isDark
                              ? 'text-neutral-200 hover:bg-white/10 bg-white/5'
                              : 'text-neutral-700 hover:bg-neutral-200/70 bg-neutral-100'
                          }`}
                        >
                          <Heading2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label="Bold"
                          title="Bold (Ctrl+B)"
                          onClick={() => applyDescFormat((t, s, e) => applyWrapFormat(t, s, e, '**', 'bold text'))}
                          className={`h-7 px-2 inline-flex items-center gap-1 rounded-md text-xs font-bold transition-colors ${
                            isDark
                              ? 'text-neutral-200 hover:bg-white/10 bg-white/5'
                              : 'text-neutral-700 hover:bg-neutral-200/70 bg-neutral-100'
                          }`}
                        >
                          <Bold className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label="Italic"
                          title="Italic (Ctrl+I)"
                          onClick={() => applyDescFormat((t, s, e) => applyWrapFormat(t, s, e, '*', 'italic text'))}
                          className={`h-7 px-2 inline-flex items-center gap-1 rounded-md text-xs italic transition-colors ${
                            isDark
                              ? 'text-neutral-200 hover:bg-white/10 bg-white/5'
                              : 'text-neutral-700 hover:bg-neutral-200/70 bg-neutral-100'
                          }`}
                        >
                          <Italic className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label="Bullet list"
                          title="Bullet list"
                          onClick={() => applyDescFormat((t, s, e) => applyLinePrefix(t, s, e, '- '))}
                          className={`h-7 px-2 inline-flex items-center gap-1 rounded-md text-xs transition-colors ${
                            isDark
                              ? 'text-neutral-200 hover:bg-white/10 bg-white/5'
                              : 'text-neutral-700 hover:bg-neutral-200/70 bg-neutral-100'
                          }`}
                        >
                          <List className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <button
                        type="button"
                        aria-label="Toggle description preview"
                        onClick={() => setDescPreview((v) => !v)}
                        className={`h-7 px-2.5 inline-flex items-center gap-1 rounded-md text-[11px] font-medium transition-colors ${
                          descPreview
                            ? 'bg-primary text-primary-foreground'
                            : isDark
                              ? 'text-neutral-300 hover:bg-white/10 bg-white/5'
                              : 'text-neutral-700 hover:bg-neutral-200/70 bg-neutral-100'
                        }`}
                      >
                        {descPreview ? <Pencil className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                        <span>{descPreview ? 'Edit' : 'Preview'}</span>
                      </button>
                    </div>

                    {descPreview ? (
                      <div
                        className={`w-full px-3 py-2.5 rounded-lg min-h-[96px] border ${
                          isDark
                            ? 'bg-zinc-900/90 border-white/15 text-neutral-200'
                            : 'bg-white border-neutral-200 text-neutral-900'
                        }`}
                      >
                        {form.description.trim() ? (
                          <FormattedDescription text={form.description} />
                        ) : (
                          <p className="text-xs text-muted-foreground">Nothing to preview yet.</p>
                        )}
                      </div>
                    ) : (
                      <div className="grid min-w-0">
                        <div
                          aria-hidden="true"
                          className="col-start-1 row-start-1 w-full px-3 py-2.5 text-base sm:text-xs font-normal leading-relaxed border border-transparent rounded-lg min-h-[96px] whitespace-pre-wrap break-words invisible pointer-events-none select-none"
                        >
                          {form.description.endsWith('\n') ? `${form.description}\u200b` : form.description || ' '}
                        </div>
                        <textarea
                          ref={descRef}
                          value={form.description}
                          onChange={(e) => set('description', e.target.value)}
                          onKeyDown={(e) => {
                            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
                              e.preventDefault();
                              applyDescFormat((t, s, end) => applyWrapFormat(t, s, end, '**', 'bold text'));
                            } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'i') {
                              e.preventDefault();
                              applyDescFormat((t, s, end) => applyWrapFormat(t, s, end, '*', 'italic text'));
                            }
                          }}
                          placeholder="Tell attendees what to expect (schedule, prerequisites, networking)..."
                          style={{
                            minHeight: '96px',
                            overflow: 'hidden',
                            resize: 'none',
                          }}
                          className={`col-start-1 row-start-1 w-full h-full px-3 py-2.5 text-base sm:text-xs font-normal leading-relaxed rounded-lg focus:outline-none focus:border-primary/50 resize-none min-h-[96px] overflow-hidden [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden [&::-webkit-scrollbar]:!w-0 [&::-webkit-scrollbar]:!h-0 ${
                            isDark
                              ? 'bg-white dark:bg-zinc-900/90 border border-neutral-200 dark:border-white/15 text-neutral-200 placeholder:text-neutral-500'
                              : 'bg-white dark:bg-zinc-900/90 border border-neutral-200 dark:border-white/15 text-neutral-900 placeholder:text-neutral-400'
                          }`}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Category Card */}
              <div
                className="p-4 rounded-[14px] premium-glass-card"
              >
                <div className="flex items-center gap-1.5 mb-2">
                  <span className={`text-xs font-medium ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>Category</span>
                  <span className="text-xs text-red-500">*</span>
                </div>
                <Select
                  value={form.category}
                  onValueChange={(val) => set('category', val)}
                >
                  <SelectTrigger
                    className={`w-full h-9 px-3 text-xs rounded-lg focus:ring-1 focus:ring-primary ${
                      isDark
                        ? 'bg-white dark:bg-zinc-900/90 border border-neutral-200 dark:border-white/15 text-neutral-200'
                        : 'bg-white dark:bg-zinc-900/90 border border-neutral-200 dark:border-white/15 text-neutral-800'
                    }`}
                  >
                    <SelectValue placeholder="Select a category…" />
                  </SelectTrigger>
                  <SelectContent
                    className={`rounded-xl shadow-2xl backdrop-blur-xl ${
                      isDark
                        ? 'border border-white/15 bg-[#252528] text-neutral-100'
                        : 'border border-neutral-200 bg-white text-neutral-900'
                    }`}
                  >
                    {EVENT_CATEGORIES.map((c) => (
                      <SelectItem key={c.id} value={c.label}>
                        <div className="flex items-center gap-2">
                          <c.icon className="w-3.5 h-3.5 transition-colors text-muted-foreground group-hover/item:text-primary group-focus/item:text-primary group-data-[highlighted]/item:text-primary" />
                          <span>{c.label}</span>
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Event Options Card */}
              <div
                className="p-4 rounded-[14px] space-y-4 premium-glass-card"
              >
                <div className="flex items-center justify-between">
                  <span className={`text-xs font-semibold uppercase tracking-wider ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                    Event Options
                  </span>
                </div>

                {/* Payout gate banner */}
                {isPaidEvent && !payoutReady && (
                  <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />
                    <div className="text-xs text-amber-600 dark:text-amber-300">
                      <p className="font-medium">Set up payouts to receive money</p>
                      <p className="mt-0.5 opacity-85">
                        You're selling paid tickets but haven't added a verified bank account. Ticket revenue is held until verified.
                      </p>
                      <Link to="/organizer/payouts" className="inline-block mt-1 font-medium underline text-amber-600 dark:text-amber-400">
                        Set up payouts →
                      </Link>
                    </div>
                  </div>
                )}

                {/* Ticket Price (single-tier mode) */}
                {!form.useTicketTypes && (
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className={`text-xs font-medium ${isDark ? 'text-neutral-300' : 'text-neutral-700'}`}>Tickets</span>
                      <div className="inline-flex rounded-full p-1 premium-glass-chip border border-border/80">
                        {([false, true] as const).map((isPaid) => {
                          const active = form.isPaid === isPaid;
                          return (
                            <button
                              key={String(isPaid)}
                              type="button"
                              onClick={() => {
                                if (!isPaid) {
                                  setForm((prev) => ({
                                    ...prev,
                                    isPaid: false,
                                    ticketPrice: '',
                                    useTicketTypes: false,
                                  }));
                                } else {
                                  set('isPaid', true);
                                }
                              }}
                              className={`px-3.5 py-1 rounded-full text-xs font-semibold transition-all ${
                                active
                                  ? 'bg-[#1981FE] text-white shadow-sm shadow-[#1981FE]/30'
                                  : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
                              }`}
                            >
                              {isPaid ? 'Paid' : 'Free'}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    {form.isPaid && (
                      <input
                        type="number"
                        min={0}
                        value={form.ticketPrice}
                        onChange={(e) => set('ticketPrice', e.target.value)}
                        placeholder="Price in ₹"
                        className={`w-full h-9 px-3 text-xs rounded-lg focus:outline-none focus:border-primary/50 ${
                          isDark
                            ? 'bg-white dark:bg-zinc-900/90 border border-neutral-200 dark:border-white/15 text-neutral-200 placeholder:text-neutral-500'
                            : 'bg-white dark:bg-zinc-900/90 border border-neutral-200 dark:border-white/15 text-neutral-900 placeholder:text-neutral-400'
                        }`}
                      />
                    )}
                  </div>
                )}

                <div className={isDark ? 'h-px bg-white/10' : 'h-px bg-neutral-150'} />

                {/* Require Approval */}
                <div className="flex items-center justify-between">
                  <div>
                    <p className={`text-xs font-medium ${isDark ? 'text-neutral-200' : 'text-neutral-800'}`}>Require Approval</p>
                    <p className={`text-[11px] ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>Review and approve guests before confirmation</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => set('requiresApproval', !form.requiresApproval)}
                    className={`w-9 h-5 rounded-full relative transition-colors flex-shrink-0 ${
                      form.requiresApproval
                        ? 'bg-primary'
                        : (isDark ? 'bg-black/40 border border-white/20' : 'bg-neutral-200 border border-neutral-300')
                    }`}
                  >
                    <span className={`absolute top-0.5 w-4 h-4 rounded-full transition-all bg-white shadow-sm ${form.requiresApproval ? 'right-0.5' : 'left-0.5'}`} />
                  </button>
                </div>

                <div className={isDark ? 'h-px bg-white/10' : 'h-px bg-neutral-150'} />

                {/* Capacity */}
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className={`text-xs font-medium ${isDark ? 'text-neutral-200' : 'text-neutral-800'}`}>Capacity</p>
                    <p className={`text-[11px] ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>Maximum attendees allowed</p>
                  </div>
                  <div className="inline-flex items-center rounded-full premium-glass-chip px-1.5 py-0.5 border border-border/80 shadow-sm gap-1">
                    <input
                      type="number"
                      min={0}
                      value={form.capacity === 0 ? '' : form.capacity}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const cap = raw === '' ? 0 : (Number.isFinite(Number.parseInt(raw, 10)) ? Number.parseInt(raw, 10) : 0);
                        set('capacity', cap);
                        if (form.useTicketTypes) {
                          setForm((prev) => ({
                            ...prev,
                            capacity: cap,
                            ticketTypes: allocateTicketSeats(cap, prev.ticketTypes),
                          }));
                        }
                      }}
                      placeholder="Unlimited"
                      className="w-20 sm:w-16 h-7 text-base sm:text-xs font-medium text-center bg-transparent no-spinner focus:outline-none text-foreground placeholder:text-muted-foreground pl-1"
                    />
                    <div className="flex flex-col -space-y-0.5 border-l border-border/60 pl-1 pr-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          const next = (form.capacity || 0) + 1;
                          set('capacity', next);
                          if (form.useTicketTypes) {
                            setForm((prev) => ({
                              ...prev,
                              capacity: next,
                              ticketTypes: allocateTicketSeats(next, prev.ticketTypes),
                            }));
                          }
                        }}
                        className="text-muted-foreground hover:text-foreground transition-colors p-0.5 hover:bg-muted/60 rounded"
                        title="Increase capacity"
                      >
                        <ChevronUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const next = Math.max(0, (form.capacity || 0) - 1);
                          set('capacity', next);
                          if (form.useTicketTypes) {
                            setForm((prev) => ({
                              ...prev,
                              capacity: next,
                              ticketTypes: allocateTicketSeats(next, prev.ticketTypes),
                            }));
                          }
                        }}
                        className="text-muted-foreground hover:text-foreground transition-colors p-0.5 hover:bg-muted/60 rounded"
                        title="Decrease capacity"
                      >
                        <ChevronDown className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>

                {form.isPaid && (
                  <>
                    <div className={isDark ? 'h-px bg-white/10' : 'h-px bg-neutral-150'} />

                    {/* Multiple ticket tiers toggle */}
                    <div className="flex items-center justify-between">
                      <div>
                        <p
                          className={`text-xs font-medium cursor-pointer select-none ${isDark ? 'text-neutral-200' : 'text-neutral-800'}`}
                          onClick={() => {
                            const next = !form.useTicketTypes;
                            setForm((prev) => ({
                              ...prev,
                              useTicketTypes: next,
                              ticketTypes: next ? allocateTicketSeats(prev.capacity, prev.ticketTypes) : prev.ticketTypes,
                            }));
                          }}
                        >
                          Multiple ticket tiers
                        </p>
                        <p className={`text-[11px] ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>Offer VIP, General, and Early bird passes</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const next = !form.useTicketTypes;
                          setForm((prev) => ({
                            ...prev,
                            useTicketTypes: next,
                            ticketTypes: next ? allocateTicketSeats(prev.capacity, prev.ticketTypes) : prev.ticketTypes,
                          }));
                        }}
                        className={`w-9 h-5 rounded-full relative transition-colors flex-shrink-0 ${
                          form.useTicketTypes
                            ? 'bg-primary'
                            : (isDark ? 'bg-black/40 border border-white/20' : 'bg-neutral-200 border border-neutral-300')
                        }`}
                      >
                        <span className={`absolute top-0.5 w-4 h-4 rounded-full transition-all bg-white shadow-sm ${form.useTicketTypes ? 'right-0.5' : 'left-0.5'}`} />
                      </button>
                    </div>
                  </>
                )}
              </div>

              {/* Multi-tier ticket cards */}
              {form.isPaid && form.useTicketTypes && (
                <div className="space-y-3">
                  <div
                    className="px-4 py-3 rounded-[14px] space-y-2 premium-glass-card"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className={isDark ? 'text-neutral-400' : 'text-neutral-500'}>
                        Allocated: <span className={`font-semibold ${isDark ? 'text-white' : 'text-neutral-900'}`}>{usedCapacity.toLocaleString()}</span> / {form.capacity.toLocaleString()}
                      </span>
                      <span className={remainingCapacity < 0 ? 'text-red-500 font-semibold' : remainingCapacity === 0 ? 'text-amber-500 font-semibold' : 'text-emerald-500 font-semibold'}>
                        {remainingCapacity < 0
                          ? `⚠ ${Math.abs(remainingCapacity)} over limit`
                          : remainingCapacity === 0
                          ? '✓ Fully allocated'
                          : `${remainingCapacity.toLocaleString()} unallocated`}
                      </span>
                    </div>
                    <div className={`h-1.5 rounded-full overflow-hidden ${isDark ? 'bg-black/30' : 'bg-neutral-100'}`}>
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${remainingCapacity < 0 ? 'bg-red-500' : 'bg-primary'}`}
                        style={{ width: `${Math.min(100, form.capacity > 0 ? (usedCapacity / form.capacity) * 100 : 0)}%` }}
                      />
                    </div>
                  </div>

                  {form.ticketTypes.map((ticket) => {
                    const otherUsed = form.ticketTypes
                      .filter((t) => t.id !== ticket.id && t.isEnabled)
                      .reduce((s, t) => s + t.count, 0);
                    const maxForThisTier = Math.max(0, form.capacity - otherUsed);

                    return (
                      <div
                        key={ticket.id}
                        className={`rounded-[14px] p-3.5 space-y-3 transition-all premium-glass-card ${ticket.isEnabled ? '' : 'opacity-60'}`}
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => updateTicket(ticket.id, { isEnabled: !ticket.isEnabled })}
                              className={`w-8 h-4.5 rounded-full relative transition-colors flex-shrink-0 ${
                                ticket.isEnabled
                                  ? 'bg-primary'
                                  : (isDark ? 'bg-black/40 border border-white/20' : 'bg-neutral-200 border border-neutral-300')
                              }`}
                            >
                              <span className={`absolute top-0.5 w-3.5 h-3.5 rounded-full transition-all bg-white shadow-sm ${ticket.isEnabled ? 'right-0.5' : 'left-0.5'}`} />
                            </button>
                            <input
                              value={ticket.name}
                              onChange={(e) => updateTicket(ticket.id, { name: e.target.value })}
                              className={`text-xs font-semibold bg-transparent border-none focus:outline-none px-1 w-32 ${isDark ? 'text-white' : 'text-neutral-900'}`}
                              placeholder="Tier name"
                            />
                          </div>
                          <div className="flex gap-1.5">
                            {Object.keys(TICKET_COLORS).map((c) => (
                              <button
                                key={c}
                                type="button"
                                onClick={() => updateTicket(ticket.id, { color: c })}
                                className={`w-3.5 h-3.5 rounded-full border transition-all ${ticket.color === c ? 'border-foreground scale-125' : 'border-transparent'}`}
                                style={{ background: c === 'gold' ? '#D4A853' : c === 'silver' ? '#9CA3AF' : c === 'blue' ? '#3B82F6' : c === 'green' ? '#10B981' : '#8B5CF6' }}
                              />
                            ))}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <span className={`text-[11px] block mb-1 ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>Price (₹)</span>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={ticket.price === 0 ? '' : String(ticket.price)}
                              onChange={(e) => {
                                const raw = e.target.value;
                                if (raw === '') { updateTicket(ticket.id, { price: 0 }); return; }
                                const digitsOnly = raw.replace(/[^\d]/g, '');
                                const nextPrice = digitsOnly === '' ? 0 : parseInt(digitsOnly, 10);
                                updateTicket(ticket.id, { price: nextPrice });
                              }}
                              className={`w-full h-8 px-2.5 text-xs rounded-lg focus:outline-none focus:border-primary/50 ${
                                isDark
                                  ? 'bg-white dark:bg-zinc-900/90 border border-neutral-200 dark:border-white/15 text-neutral-200 placeholder:text-neutral-500'
                                  : 'bg-white dark:bg-zinc-900/90 border border-neutral-200 dark:border-white/15 text-neutral-900 placeholder:text-neutral-400'
                              }`}
                              placeholder="0 = free"
                            />
                          </div>
                          <div>
                            <span className={`text-[11px] block mb-1 ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>Seats</span>
                            <input
                              type="number"
                              min={0}
                              value={ticket.count === 0 ? '' : ticket.count}
                              onChange={(e) => {
                                const raw = e.target.value;
                                const nextCount = raw === '' ? 0 : (Number.isFinite(Number.parseInt(raw, 10)) ? Number.parseInt(raw, 10) : 0);
                                handleTicketCountChange(ticket.id, nextCount);
                              }}
                              className={`w-full h-8 px-2.5 text-xs rounded-lg focus:outline-none focus:border-primary/50 ${
                                isDark
                                  ? 'bg-white dark:bg-zinc-900/90 border border-neutral-200 dark:border-white/15 text-neutral-200'
                                  : 'bg-white dark:bg-zinc-900/90 border border-neutral-200 dark:border-white/15 text-neutral-900'
                              } ${ticket.isEnabled && ticket.count > maxForThisTier ? 'border-red-400' : ''}`}
                            />
                          </div>
                        </div>

                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <span className={`text-[11px] ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>Benefits</span>
                            <button
                              type="button"
                              onClick={() => addBenefit(ticket.id)}
                              className="text-[11px] text-primary hover:underline flex items-center gap-1 font-medium"
                            >
                              <Plus className="w-3 h-3" /> Add
                            </button>
                          </div>
                          <div className="space-y-1.5">
                            {ticket.benefits.map((benefit, idx) => (
                              <div key={idx} className="flex items-center gap-1.5">
                                <span className="text-primary text-xs">✓</span>
                                <input
                                  value={benefit}
                                  onChange={(e) => updateBenefit(ticket.id, idx, e.target.value)}
                                  className={`h-7 px-2 text-xs flex-1 rounded-md focus:outline-none focus:border-primary/50 ${
                                    isDark
                                      ? 'bg-white dark:bg-zinc-900/90 border border-neutral-200 dark:border-white/15 text-neutral-200 placeholder:text-neutral-500'
                                      : 'bg-white dark:bg-zinc-900/90 border border-neutral-200 dark:border-white/15 text-neutral-900 placeholder:text-neutral-400'
                                  }`}
                                  placeholder="e.g. VIP seating"
                                />
                                <button type="button" onClick={() => removeBenefit(ticket.id, idx)} className="text-neutral-400 hover:text-red-500 p-1">
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* ── Organizer Details (Optional) ── */}
              <div className="space-y-2.5 pt-2">
                <p className={`text-xs font-semibold uppercase tracking-wider ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                  Organizer (Optional)
                </p>
                <div className="p-4 rounded-[14px] premium-glass-card space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="organizer-name"
                        className={`block text-[11px] font-medium mb-1 ${isDark ? 'text-neutral-300' : 'text-neutral-700'}`}
                      >
                        Organizer Name
                      </label>
                      <input
                        id="organizer-name"
                        value={form.organizerName}
                        onChange={(e) => set('organizerName', e.target.value)}
                        placeholder="e.g. Alex Rivera"
                        className={`w-full h-9 px-3 rounded-lg text-base sm:text-xs font-medium focus:outline-none focus:ring-1 focus:ring-primary ${
                          isDark
                            ? 'bg-black/20 border border-white/10 text-white placeholder:text-neutral-500'
                            : 'bg-neutral-50 border border-neutral-200 text-neutral-900 placeholder:text-neutral-400'
                        }`}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="organizer-company"
                        className={`block text-[11px] font-medium mb-1 ${isDark ? 'text-neutral-300' : 'text-neutral-700'}`}
                      >
                        Organization / Company
                      </label>
                      <input
                        id="organizer-company"
                        value={form.organizerCompany}
                        onChange={(e) => set('organizerCompany', e.target.value)}
                        placeholder="e.g. WiseIn Community"
                        className={`w-full h-9 px-3 rounded-lg text-base sm:text-xs font-medium focus:outline-none focus:ring-1 focus:ring-primary ${
                          isDark
                            ? 'bg-black/20 border border-white/10 text-white placeholder:text-neutral-500'
                            : 'bg-neutral-50 border border-neutral-200 text-neutral-900 placeholder:text-neutral-400'
                        }`}
                      />
                    </div>
                  </div>
                  <p className={`text-[11px] ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                    Shown under Hosted by on the event page. Leave blank to use your profile details.
                  </p>
                </div>
              </div>

              {/* ── Speakers (Optional) ── */}
              <div className="space-y-2.5 pt-2">
                  <div className="flex items-center justify-between">
                    <p className={`text-xs font-semibold uppercase tracking-wider ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                      Speakers (Optional)
                    </p>
                    <button
                      type="button"
                      onClick={addSpeaker}
                      className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add speaker
                    </button>
                  </div>

                  {speakers.length === 0 ? (
                    <div className="p-4 rounded-[14px] premium-glass-card flex items-center justify-between gap-3">
                      <p className={`text-xs ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                        Highlight guest speakers or panelists (name, title, company, bio).
                      </p>
                      <Button type="button" size="sm" variant="outline" onClick={addSpeaker} className="h-8 px-3 text-xs shrink-0">
                        <Plus className="w-3.5 h-3.5 mr-1" /> Add
                      </Button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {speakers.map((s, sIdx) => (
                        <div key={s.id} className="p-4 rounded-[14px] premium-glass-card space-y-3">
                          <div className="flex items-center justify-between">
                            <span className={`text-xs font-semibold ${isDark ? 'text-neutral-300' : 'text-neutral-700'}`}>
                              Speaker {sIdx + 1}
                            </span>
                            <button
                              type="button"
                              onClick={() => removeSpeaker(s.id)}
                              className="inline-flex items-center gap-1 text-xs text-neutral-400 hover:text-red-500"
                              aria-label="Remove speaker"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Remove
                            </button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div>
                              <label className={`block text-[11px] font-medium mb-1 ${isDark ? 'text-neutral-300' : 'text-neutral-700'}`}>
                                Name
                              </label>
                              <input
                                value={s.name}
                                onChange={(e) => updateSpeaker(s.id, { name: e.target.value })}
                                placeholder="Speaker name"
                                className={`w-full h-9 px-3 rounded-lg text-base sm:text-xs font-medium focus:outline-none focus:ring-1 focus:ring-primary ${
                                  isDark
                                    ? 'bg-black/20 border border-white/10 text-white placeholder:text-neutral-500'
                                    : 'bg-neutral-50 border border-neutral-200 text-neutral-900 placeholder:text-neutral-400'
                                }`}
                              />
                            </div>
                            <div>
                              <label className={`block text-[11px] font-medium mb-1 ${isDark ? 'text-neutral-300' : 'text-neutral-700'}`}>
                                Title
                              </label>
                              <input
                                value={s.title}
                                onChange={(e) => updateSpeaker(s.id, { title: e.target.value })}
                                placeholder="e.g. Founder & CEO"
                                className={`w-full h-9 px-3 rounded-lg text-base sm:text-xs font-medium focus:outline-none focus:ring-1 focus:ring-primary ${
                                  isDark
                                    ? 'bg-black/20 border border-white/10 text-white placeholder:text-neutral-500'
                                    : 'bg-neutral-50 border border-neutral-200 text-neutral-900 placeholder:text-neutral-400'
                                }`}
                              />
                            </div>
                          </div>

                          <div>
                            <label className={`block text-[11px] font-medium mb-1 ${isDark ? 'text-neutral-300' : 'text-neutral-700'}`}>
                              Company
                            </label>
                            <input
                              value={s.company}
                              onChange={(e) => updateSpeaker(s.id, { company: e.target.value })}
                              placeholder="Company or organization"
                              className={`w-full h-9 px-3 rounded-lg text-base sm:text-xs font-medium focus:outline-none focus:ring-1 focus:ring-primary ${
                                isDark
                                  ? 'bg-black/20 border border-white/10 text-white placeholder:text-neutral-500'
                                  : 'bg-neutral-50 border border-neutral-200 text-neutral-900 placeholder:text-neutral-400'
                              }`}
                            />
                          </div>

                          <div>
                            <label className={`block text-[11px] font-medium mb-1 ${isDark ? 'text-neutral-300' : 'text-neutral-700'}`}>
                              Bio
                            </label>
                            <textarea
                              rows={2}
                              value={s.bio}
                              onChange={(e) => updateSpeaker(s.id, { bio: e.target.value })}
                              placeholder="Short speaker bio..."
                              className={`w-full px-3 py-2 rounded-lg text-base sm:text-xs font-normal focus:outline-none focus:ring-1 focus:ring-primary resize-none ${
                                isDark
                                  ? 'bg-black/20 border border-white/10 text-white placeholder:text-neutral-500'
                                  : 'bg-neutral-50 border border-neutral-200 text-neutral-900 placeholder:text-neutral-400'
                              }`}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
              </div>

              {/* ── Registration Questions (Custom Form) ── */}
              <div className="space-y-2.5 pt-2">
                  <div className="flex items-center justify-between">
                    <p className={`text-xs font-semibold uppercase tracking-wider ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                      Registration Form
                    </p>
                    <button
                      type="button"
                      onClick={addQuestion}
                      className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add question
                    </button>
                  </div>

                  {customQuestions.length === 0 ? (
                    <div className="p-4 rounded-[14px] premium-glass-card flex items-center justify-between gap-3">
                      <p className={`text-xs ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                        Ask attendees custom questions (Yes/No, Short answer, Long answer, Multiple choice).
                      </p>
                      <Button type="button" size="sm" variant="outline" onClick={addQuestion} className="h-8 px-3 text-xs shrink-0">
                        <Plus className="w-3.5 h-3.5 mr-1" /> Add
                      </Button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {customQuestions.map((q, qIdx) => (
                        <div key={q.id} className="p-4 rounded-[14px] premium-glass-card space-y-3">
                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              value={q.prompt}
                              onChange={(e) => updateQuestion(q.id, { prompt: e.target.value })}
                              placeholder={`Question ${qIdx + 1}`}
                              className={`flex-1 h-9 px-3 rounded-lg text-base sm:text-xs font-medium focus:outline-none focus:ring-1 focus:ring-primary ${
                                isDark
                                  ? 'bg-black/20 border border-white/10 text-white placeholder:text-neutral-500'
                                  : 'bg-neutral-50 border border-neutral-200 text-neutral-900 placeholder:text-neutral-400'
                              }`}
                            />
                            <Select
                              value={q.type}
                              onValueChange={(val) =>
                                updateQuestion(q.id, {
                                  type: val as EventQuestionType,
                                  options:
                                    val === 'MULTIPLE_CHOICE' && q.options.length < 2
                                      ? ['Option 1', 'Option 2']
                                      : q.options,
                                })
                              }
                            >
                              <SelectTrigger className="w-full sm:w-44 h-9 px-3 text-xs rounded-lg">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="TEXT" className="text-xs">Short answer</SelectItem>
                                <SelectItem value="TEXTAREA" className="text-xs">Long answer</SelectItem>
                                <SelectItem value="MULTIPLE_CHOICE" className="text-xs">Multiple choice</SelectItem>
                                <SelectItem value="YES_NO" className="text-xs">Yes / No</SelectItem>
                                <SelectItem value="SELECT" className="text-xs">Dropdown</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>

                          {q.type === 'TEXT' && (
                            <p className={`text-[11px] italic px-1 ${isDark ? 'text-neutral-500' : 'text-neutral-400'}`}>
                              Short answer text
                            </p>
                          )}
                          {q.type === 'TEXTAREA' && (
                            <p className={`text-[11px] italic px-1 ${isDark ? 'text-neutral-500' : 'text-neutral-400'}`}>
                              Long answer text
                            </p>
                          )}
                          {q.type === 'YES_NO' && (
                            <div className="flex gap-2">
                              {['Yes', 'No'].map((label) => (
                                <span
                                  key={label}
                                  className={`px-3 py-1 rounded-md border text-[11px] font-medium ${
                                    isDark ? 'border-white/10 text-neutral-300' : 'border-neutral-200 text-neutral-600'
                                  }`}
                                >
                                  {label}
                                </span>
                              ))}
                            </div>
                          )}
                          {(q.type === 'MULTIPLE_CHOICE' || q.type === 'SELECT') && (
                            <div className="space-y-2">
                              {q.options.map((opt, optIdx) => (
                                <div key={optIdx} className="flex items-center gap-2">
                                  <span className={`w-3.5 h-3.5 rounded-full border shrink-0 ${isDark ? 'border-white/30' : 'border-neutral-300'}`} />
                                  <input
                                    value={opt}
                                    onChange={(e) => updateQuestionOption(q.id, optIdx, e.target.value)}
                                    placeholder={`Option ${optIdx + 1}`}
                                    className={`flex-1 h-8 px-2.5 rounded-md text-xs focus:outline-none focus:ring-1 focus:ring-primary ${
                                      isDark
                                        ? 'bg-black/20 border border-white/10 text-neutral-200'
                                        : 'bg-neutral-50 border border-neutral-200 text-neutral-900'
                                    }`}
                                  />
                                  {q.options.length > 1 && (
                                    <button
                                      type="button"
                                      onClick={() => removeQuestionOption(q.id, optIdx)}
                                      className="p-1 text-neutral-400 hover:text-red-500"
                                      aria-label="Remove option"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              ))}
                              <button
                                type="button"
                                onClick={() => addQuestionOption(q.id)}
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline pl-5"
                              >
                                <Plus className="w-3 h-3" /> Add option
                              </button>
                            </div>
                          )}

                          <div className={`pt-2 flex items-center justify-between border-t ${isDark ? 'border-white/10' : 'border-neutral-200/70'}`}>
                            <label className={`flex items-center gap-2 text-xs cursor-pointer ${isDark ? 'text-neutral-300' : 'text-neutral-700'}`}>
                              <input
                                type="checkbox"
                                checked={q.required}
                                onChange={(e) => updateQuestion(q.id, { required: e.target.checked })}
                                className="rounded border-border accent-primary"
                              />
                              Required
                            </label>
                            <button
                              type="button"
                              onClick={() => removeQuestion(q.id)}
                              className="inline-flex items-center gap-1 text-xs text-neutral-400 hover:text-red-500"
                              aria-label="Delete question"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Remove
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
              </div>

              {/* ── AI-Generated Automated Email Templates ── */}
              <EventEmailTemplatesSection
                value={emailTemplates}
                onChange={setEmailTemplates}
                eventContext={{
                  title: form.title,
                  description: form.description,
                  startDate: toISO(form.startDate, form.startTime) ?? undefined,
                  endDate: toISO(form.endDate, form.endTime) ?? undefined,
                  timezone: form.timezone,
                  location: [
                    form.address,
                    form.city,
                    stateOptions.find((s) => s.code === form.state)?.name ?? form.state,
                    countryOptions.find((c) => c.code === form.country)?.name ?? form.country,
                  ]
                    .filter(Boolean)
                    .join(', '),
                  organizerName: form.organizerName,
                  organizerCompany: form.organizerCompany,
                  requiresApproval: form.requiresApproval,
                }}
                isDark={isDark}
              />

              {/* Submit button — matches primary CTA across the app */}
              <Button
                type="button"
                className="w-full h-11"
                onClick={handleSubmit}
                disabled={createMutation.isPending || updateMutation.isPending}
              >
                {isEdit
                  ? (updateMutation.isPending ? 'Saving…' : 'Save Changes')
                  : (createMutation.isPending ? 'Creating…' : 'Create Event')}
              </Button>

              {missingHints.length > 0 && (
                <p className={`text-center text-[11px] ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                  Still needed: {missingHints.join(' · ')}
                </p>
              )}

            </div>
          </div>
        </div>
      </div>
      {/* Signed-out gate: pick a path, then sign in. Both steps are locked
          (no dismiss) — auth is required to use this page. */}
      <RoleChoiceModal
        open={gateStep === 'choose'}
        onOpenChange={() => {}}
        onChoose={(role) => setGateStep(role)}
        locked
      />
      <SignInModal
        open={gateStep === 'organizer' || gateStep === 'attendee'}
        onOpenChange={() => {}}
        onBack={() => setGateStep('choose')}
        locked
        roleIntent={gateStep === 'attendee' ? 'attendee' : 'organizer'}
        intendedRoute={gateStep === 'attendee' ? '/dashboard' : '/organizer/events/create'}
        title={gateStep === 'attendee' ? 'Sign in to attend events' : 'Sign in to create your event'}
        description={
          gateStep === 'attendee'
            ? 'Sign in to RSVP, get tickets, and connect at events.'
            : 'Save and publish your event in a moment, sign in with email or Google.'
        }
      />
    </OrganizerLayout>
  );
};

export default CreateEventPage;
