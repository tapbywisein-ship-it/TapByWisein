import { useRef, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Surface } from '@/components/Surface';
import { FormattedDescription } from '@/components/FormattedDescription';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useEventGuests, usePublishEvent, useUpdateEvent } from '@/hooks/useOrganizer';
import { useEventContext } from '@/components/OrganizerEventLayout';
import { eventsService } from '@/services/events.service';
import { apiUpload } from '@/services/api';
import { getTheme } from '@/lib/eventThemes';
import { LONG_ANSWER_MAX_WORDS, SHORT_ANSWER_MAX_WORDS } from '@/lib/eventQuestions';
import { motion } from 'framer-motion';
import {
  Calendar, MapPin, Video, Users, CheckCircle2,
  Clock, Tag, Globe, Send, Copy, AlertCircle, CopyPlus, Star, MessageSquareQuote, Pencil, Camera, Loader2, X,
  UserCheck, HelpCircle, Mic, Mail, ShieldCheck, Ticket,
} from 'lucide-react';
import { toast } from 'sonner';

const OrgEventDetail = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { event, isLoading: eventLoading } = useEventContext();
  const { data: guestsData, isLoading: guestsLoading, isError: guestsError } = useEventGuests(id!, { limit: 8 });
  const publishMutation = usePublishEvent();
  const updateMutation = useUpdateEvent();
  const coverInputRef = useRef<HTMLInputElement>(null);
  const [coverUploading, setCoverUploading] = useState(false);
  const [confirmRemoveCover, setConfirmRemoveCover] = useState(false);

  const duplicate = useMutation({
    mutationFn: () => eventsService.duplicateEvent(id!),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['organizer', 'events'] });
      toast.success('Duplicated — opening the new draft');
      navigate(`/organizer/events/${res.data.id}`);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const { data: questions = [], isLoading: questionsLoading } = useQuery({
    queryKey: ['events', 'questions', id],
    queryFn: () => eventsService.listQuestions(id!),
    select: (res) => res.data,
    enabled: !!id,
  });

  const { data: speakers = [] } = useQuery({
    queryKey: ['events', 'speakers', id],
    queryFn: () => eventsService.listSpeakers(id!),
    select: (res) => res.data,
    enabled: !!id,
  });

  const eventEnded = !!event && new Date(event.endDate) < new Date();
  const { data: feedback } = useQuery({
    queryKey: ['organizer', 'feedback-summary', id],
    queryFn: () => eventsService.getFeedbackSummary(id!),
    select: (res) => res.data,
    enabled: !!id && eventEnded,
    staleTime: 60_000,
  });

  const guests       = guestsData?.guests ?? [];
  const totalGuests  = guestsData?.summary?.total ?? guestsData?.pagination?.total ?? guests.length;
  const checkedIn    = guestsData?.summary?.checkedIn ?? guests.filter((g) => g.checkedIn).length;
  const waitlisted   = guestsData?.summary?.waitlisted ?? guests.filter((g) => g.status === 'WAITLISTED').length;

  const handleShare = () => {
    const link = `${window.location.origin}/e/${id}`;
    navigator.clipboard.writeText(link).then(() => {
      toast.success('Event link copied to clipboard!');
    }).catch(() => {
      prompt('Copy this link to share the event:', link);
    });
  };

  const handlePublish = async () => {
    if (!id) return;
    // usePublishEvent already toasts on success — no duplicate here.
    await publishMutation.mutateAsync(id);
  };

  const handleCoverFile = async (file: File) => {
    if (!id) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Please select an image file');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('Image must be under 5MB');
      return;
    }
    setCoverUploading(true);
    try {
      const res = await apiUpload<{ data: { url: string } }>('/media/upload', file);
      await updateMutation.mutateAsync({ id, payload: { coverImage: res.data.url } });
    } catch {
      toast.error('Failed to update cover image');
    } finally {
      setCoverUploading(false);
    }
  };

  const handleRemoveCover = async () => {
    if (!id) return;
    setCoverUploading(true);
    try {
      await updateMutation.mutateAsync({ id, payload: { coverImage: '' } });
    } finally {
      setCoverUploading(false);
    }
  };

  if (eventLoading) {
    return (
      <>
        <div className="space-y-4 animate-pulse">
          <div className="h-48 bg-muted/40 rounded-2xl" />
          <div className="h-8 bg-muted/40 rounded w-1/2" />
          <div className="h-4 bg-muted/40 rounded w-1/3" />
        </div>
      </>
    );
  }

  if (!event) {
    return (
      <>
        <div className="text-center py-16">
          <p className="text-muted-foreground">Event not found.</p>
          <Button className="mt-4" asChild>
            <Link to="/organizer/dashboard">Back to Dashboard</Link>
          </Button>
        </div>
      </>
    );
  }

  const startDate = new Date(event.startDate);
  const endDate   = new Date(event.endDate);
  const isPast    = endDate < new Date();

  return (
    <>
      <div className="space-y-6 pb-10 max-w-4xl mx-auto">

        {/* Cover Image */}
        <input
          ref={coverInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleCoverFile(f);
            e.target.value = '';
          }}
        />
        {event.coverImage ? (
          <div className="flex justify-center my-4">
            <div className="relative inline-block group">
              <img
                src={event.coverImage}
                alt={event.title}
                loading="lazy"
                className="max-h-[380px] sm:max-h-[420px] max-w-full w-auto h-auto object-contain block mx-auto"
                style={{ maxHeight: '400px', maxWidth: '100%', width: 'auto', height: 'auto', display: 'block' }}
              />
              {event.status !== 'CANCELLED' && (
                <div className="absolute top-2 right-2 flex items-center gap-1.5 opacity-90 hover:opacity-100 transition-opacity">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={coverUploading}
                    onClick={() => coverInputRef.current?.click()}
                    className="h-7 px-2.5 text-xs rounded-full bg-black/65 hover:bg-black/85 text-white border border-white/15 backdrop-blur-sm shadow-sm"
                  >
                    {coverUploading ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <Camera className="w-3.5 h-3.5 mr-1.5" />}
                    {coverUploading ? 'Updating…' : 'Edit Cover'}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={coverUploading}
                    onClick={() => setConfirmRemoveCover(true)}
                    className="h-7 w-7 p-0 rounded-full bg-black/65 hover:bg-black/85 text-white border border-white/15 backdrop-blur-sm shadow-sm"
                    aria-label="Remove cover image"
                    title="Remove cover"
                  >
                    <X className="w-3.5 h-3.5" />
                  </Button>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div
            className="relative h-28 sm:h-36 w-full rounded-2xl overflow-hidden border border-border my-2"
            style={{ background: getTheme(event.theme).bannerGradient }}
            role="img"
            aria-label={`Default cover for ${event.title}`}
          >
            {event.status !== 'CANCELLED' && (
              <div className="absolute top-2 right-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={coverUploading}
                  onClick={() => coverInputRef.current?.click()}
                  className="h-7 px-2.5 text-xs rounded-full bg-black/65 hover:bg-black/85 text-white border border-white/15 backdrop-blur-sm shadow-sm"
                >
                  {coverUploading ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <Camera className="w-3.5 h-3.5 mr-1.5" />}
                  {coverUploading ? 'Uploading…' : 'Add Cover'}
                </Button>
              </div>
            )}
          </div>
        )}

        {/* Status + Highlighted Edit & Publish Buttons */}
        <div className="flex items-center justify-between gap-3 flex-wrap p-4 rounded-2xl border border-sky-500/20 bg-card/90 backdrop-blur-xl shadow-lg">
          <div className="flex items-center gap-2.5 flex-wrap">
            <span className={`text-xs px-3 py-1 rounded-full font-bold border ${
              event.status === 'PUBLISHED'  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400' :
              event.status === 'DRAFT'      ? 'border-amber-500/40 bg-amber-500/15 text-amber-400' :
              event.status === 'CANCELLED'  ? 'border-red-500/40 bg-red-500/15 text-red-400' :
              'border-border text-muted-foreground'
            }`}>{event.status}</span>
            {event.category && (
              <span className="text-xs px-3 py-1 rounded-full border border-sky-500/30 bg-sky-500/10 text-sky-400 font-semibold">
                {event.category}
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            <Button
              size="sm"
              variant="outline"
              onClick={() => duplicate.mutate()}
              disabled={duplicate.isPending}
              title="Clone this event into a new draft — run it again"
              className="rounded-xl font-semibold px-4 shadow-sm"
            >
              <CopyPlus className="w-4 h-4 mr-1.5" />
              {duplicate.isPending ? 'Duplicating…' : 'Duplicate'}
            </Button>
            {/* Only drafts can be edited: the edit page sends any other event back here. */}
            {event.status === 'DRAFT' && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => navigate(`/organizer/events/${id}/edit`)}
                className="rounded-xl border-primary/40 bg-primary/10 hover:bg-primary/20 text-primary font-bold px-4 shadow-sm"
              >
                <Pencil className="w-4 h-4 mr-1.5" />
                Edit Event
              </Button>
            )}
            {event.status === 'DRAFT' && (
              <Button
                size="sm"
                onClick={handlePublish}
                disabled={publishMutation.isPending}
                className="rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground font-extrabold px-5 shadow-md shadow-primary/25"
              >
                <Send className="w-4 h-4 mr-1.5" />
                {publishMutation.isPending ? 'Publishing…' : 'Publish Event'}
              </Button>
            )}
          </div>
        </div>

        {/* Post-event feedback summary */}
        {eventEnded && feedback && feedback.count > 0 && (
          <Surface>
            <div className="flex items-center gap-2 mb-3">
              <MessageSquareQuote className="w-4 h-4 text-muted-foreground" />
              <h2 className="text-sm font-semibold text-foreground">Attendee feedback</h2>
              <span className="text-xs text-muted-foreground">({feedback.count} response{feedback.count !== 1 ? 's' : ''})</span>
            </div>
            <div className="grid grid-cols-2 gap-3 mb-3">
              <div className="rounded-xl bg-muted/30 border border-border p-3 text-center">
                <p className="text-2xl font-bold text-foreground flex items-center justify-center gap-1">
                  {feedback.avgRating ?? '—'} <Star className="w-4 h-4 text-amber-400 fill-amber-400" />
                </p>
                <p className="text-[11px] text-muted-foreground mt-0.5">Average rating</p>
              </div>
              <div className="rounded-xl bg-muted/30 border border-border p-3 text-center">
                <p className={`text-2xl font-bold ${feedback.npsScore !== null && feedback.npsScore >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                  {feedback.npsScore !== null ? feedback.npsScore : '—'}
                </p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  NPS {feedback.npsResponses > 0 ? `(${feedback.npsResponses} answers)` : ''}
                </p>
              </div>
            </div>
            {feedback.comments.length > 0 && (
              <div className="space-y-2">
                {feedback.comments.slice(0, 5).map((c, i) => (
                  <div key={i} className="rounded-lg bg-muted/30 border border-border px-3 py-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-foreground">{c.name}</span>
                      <span className="text-[11px] text-amber-500">{'★'.repeat(c.rating)}</span>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">{c.comment}</p>
                  </div>
                ))}
              </div>
            )}
          </Surface>
        )}

        {guestsError && (
          <div className="flex items-center gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            Failed to load guest data. Try refreshing.
          </div>
        )}

        {/* Key Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {[
            { label: 'Registered',  value: totalGuests,          icon: Users },
            { label: 'Checked In',  value: checkedIn,            icon: CheckCircle2 },
            { label: 'Waitlisted',  value: waitlisted,           icon: Clock },
            { label: 'Capacity',    value: event.capacity > 0 ? event.capacity : 'Unlimited',  icon: Users },
          ].map(({ label, value, icon: Icon }) => (
            <Surface key={label} padding="md" className="text-center">
              <Icon className="w-4 h-4 text-muted-foreground mx-auto mb-1.5" />
              <p className="text-2xl font-bold text-foreground">{value}</p>
              <p className="text-xs text-muted-foreground">{label}</p>
            </Surface>
          ))}
        </div>

        {/* Details */}
        <Surface>
          <h2 className="text-lg font-semibold text-foreground mb-4">Event Details</h2>
          <div className="space-y-3 text-sm">
            {/* Organizer */}
            {(() => {
              const hostName =
                event.organizerName ||
                (event.organizer?.profile
                  ? `${event.organizer.profile.firstName} ${event.organizer.profile.lastName}`.trim()
                  : event.organizer?.username) ||
                'Organizer';
              const hostCompany = event.organizerCompany || event.organizer?.profile?.company;
              return (
                <div className="flex items-start gap-3">
                  <UserCheck className="w-4 h-4 text-primary mt-0.5 flex-shrink-0" />
                  <div>
                    <p className="text-xs text-muted-foreground">Organizer</p>
                    <p className="text-foreground font-medium">
                      {hostName}
                      {hostCompany ? <span className="text-muted-foreground font-normal"> · {hostCompany}</span> : null}
                    </p>
                  </div>
                </div>
              );
            })()}

            <div className="flex items-start gap-3">
              <Calendar className="w-4 h-4 text-primary mt-0.5 flex-shrink-0" />
              <div>
                <p className="text-foreground font-medium">
                  {startDate.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
                </p>
                <p className="text-muted-foreground text-xs">
                  {startDate.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}
                  {' - '}
                  {endDate.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}
                  {isPast && <span className="ml-2 text-red-400">(Past)</span>}
                </p>
              </div>
            </div>

            {(event.locationType === 'IN_PERSON' || event.locationType === 'HYBRID') && (event.address || event.city) && (
              <div className="flex items-start gap-3">
                <MapPin className="w-4 h-4 text-primary mt-0.5 flex-shrink-0" />
                <div>
                  <p className="text-foreground font-medium">{event.address ?? event.city}</p>
                  {(event.city || event.state || event.country) && (
                    <p className="text-muted-foreground text-xs">
                      {[event.city, event.state, event.country, event.pincode].filter(Boolean).join(', ')}
                    </p>
                  )}
                </div>
              </div>
            )}

            {(event.locationType === 'VIRTUAL' || event.locationType === 'HYBRID') && event.meetingUrl && (
              <div className="flex items-start gap-3">
                <Video className="w-4 h-4 text-primary mt-0.5 flex-shrink-0" />
                <a href={event.meetingUrl} target="_blank" rel="noopener noreferrer"
                  className="text-primary hover:underline truncate">{event.meetingUrl}</a>
              </div>
            )}

            <div className="flex items-center gap-3">
              <Globe className="w-4 h-4 text-primary flex-shrink-0" />
              <span className="text-muted-foreground capitalize">{event.locationType?.toLowerCase().replace('_', ' ')}</span>
              <span className="text-border">·</span>
              <span className="text-muted-foreground capitalize">{event.visibility?.toLowerCase()}</span>
            </div>

            {/* Pricing / Ticket summary */}
            <div className="flex items-start gap-3">
              <Ticket className="w-4 h-4 text-primary mt-0.5 flex-shrink-0" />
              <div className="text-foreground font-medium">
                {Array.isArray(event.ticketTypes) && event.ticketTypes.some((t) => t.isEnabled !== false) ? (
                  <div className="flex flex-wrap gap-1.5">
                    {event.ticketTypes
                      .filter((t) => t.isEnabled !== false)
                      .map((t) => (
                        <span key={t.id} className="chip text-[11px]">
                          {t.name}: {t.price > 0 ? `₹${Number(t.price).toLocaleString()}` : 'Free'} ({t.count} seats)
                        </span>
                      ))}
                  </div>
                ) : event.ticketPrice && Number(event.ticketPrice) > 0 ? (
                  <span>₹{Number(event.ticketPrice).toLocaleString()}</span>
                ) : (
                  <span>Free</span>
                )}
              </div>
            </div>

            {/* Registration & Email options */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-primary" />
                {event.requiresApproval ? 'Approval required' : 'Instant confirmation'}
              </span>
              <span>· Waitlist {event.waitlistEnabled ? 'on' : 'off'}</span>
              <span className="inline-flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-primary" />
                Automated emails: <strong className="text-foreground font-medium">{event.emailTemplates?.enabled === false ? 'Off' : 'On'}</strong>
              </span>
            </div>

            {event.tags && event.tags.length > 0 && (
              <div className="flex items-start gap-3">
                <Tag className="w-4 h-4 text-primary mt-0.5 flex-shrink-0" />
                <div className="flex flex-wrap gap-1.5">
                  {event.tags.map((tag) => (
                    <span key={tag} className="chip text-[11px]">{tag}</span>
                  ))}
                </div>
              </div>
            )}

            {/* Shareable link */}
            <div className="pt-2 border-t border-border/50">
              <p className="text-xs text-muted-foreground mb-2">Attendee registration link</p>
              <div className="flex items-center gap-2 bg-muted/30 rounded-xl px-3 py-2">
                <span className="text-xs text-muted-foreground flex-1 truncate">
                  {window.location.origin}/e/{id}
                </span>
                <button
                  onClick={handleShare}
                  className="text-primary hover:text-primary/80 transition-colors flex-shrink-0"
                  title="Copy link"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
              </div>
              <p className="text-[11px] text-muted-foreground mt-1.5">
                Share this link with attendees so they can view and register for the event.
              </p>
            </div>
          </div>
        </Surface>

        {/* Description */}
        <Surface>
          <h2 className="text-lg font-semibold text-foreground mb-3">Description</h2>
          <FormattedDescription text={event.description} className="text-muted-foreground" />
        </Surface>

        {/* Registration Questions */}
        <Surface>
          <div className="flex items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2">
              <HelpCircle className="w-4 h-4 text-primary" />
              <h2 className="text-lg font-semibold text-foreground">Registration Questions</h2>
              {questions.length > 0 && (
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                  {questions.length}
                </span>
              )}
            </div>
            {event.status === 'DRAFT' && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => navigate(`/organizer/events/${id}/edit`)}
                className="text-xs"
              >
                <Pencil className="w-3.5 h-3.5 mr-1" /> Edit in Form
              </Button>
            )}
          </div>

          {questionsLoading ? (
            <div className="space-y-2">
              <div className="h-12 bg-muted/40 rounded-xl animate-pulse" />
              <div className="h-12 bg-muted/40 rounded-xl animate-pulse" />
            </div>
          ) : questions.length === 0 ? (
            <p className="text-sm text-muted-foreground">No custom registration questions configured.</p>
          ) : (
            <div className="space-y-2.5">
              {questions.map((q, qIdx) => {
                const typeLabel =
                  q.type === 'TEXT'
                    ? `Short answer · max ${SHORT_ANSWER_MAX_WORDS} words`
                    : q.type === 'TEXTAREA'
                      ? `Long answer · max ${LONG_ANSWER_MAX_WORDS} words`
                      : q.type === 'MULTIPLE_CHOICE'
                        ? 'Multiple choice'
                        : q.type === 'YES_NO'
                          ? 'Yes / No'
                          : 'Dropdown';
                return (
                  <div key={q.id} className="rounded-xl border border-border bg-muted/20 px-3.5 py-3 space-y-1.5">
                    <div className="flex items-start justify-between gap-2 flex-wrap">
                      <p className="text-sm font-medium text-foreground">
                        <span className="text-muted-foreground mr-1.5">{qIdx + 1}.</span>
                        {q.prompt}
                        {q.required && <span className="ml-1 text-rose-500">*</span>}
                      </p>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {q.required && (
                          <span className="text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-500 border border-rose-500/20">
                            Required
                          </span>
                        )}
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-muted text-muted-foreground border border-border">
                          {typeLabel}
                        </span>
                      </div>
                    </div>
                    {Array.isArray(q.options) && q.options.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {q.options.map((opt, idx) => (
                          <span key={idx} className="text-[11px] px-2 py-0.5 rounded-md bg-background border border-border text-muted-foreground">
                            {opt}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Surface>

        {/* Speakers */}
        {speakers.length > 0 && (
          <Surface>
            <div className="flex items-center gap-2 mb-4">
              <Mic className="w-4 h-4 text-primary" />
              <h2 className="text-lg font-semibold text-foreground">Speakers</h2>
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                {speakers.length}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {speakers.map((sp) => (
                <div key={sp.id} className="rounded-xl border border-border bg-muted/20 p-3.5 space-y-1">
                  <p className="text-sm font-semibold text-foreground">{sp.name}</p>
                  {(sp.title || sp.company) && (
                    <p className="text-xs text-muted-foreground">
                      {[sp.title, sp.company].filter(Boolean).join(' · ')}
                    </p>
                  )}
                  {sp.bio && (
                    <p className="text-xs text-muted-foreground pt-1 leading-relaxed">{sp.bio}</p>
                  )}
                </div>
              ))}
            </div>
          </Surface>
        )}

        {/* Attendees */}
        <Surface>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold text-foreground">Attendees</h2>
            <Button variant="ghost" size="sm" asChild>
              <Link to={`/organizer/events/${id}/guests`}>View All</Link>
            </Button>
          </div>

          {guestsLoading ? (
            <div className="space-y-2">
              {[...Array(4)].map((_, i) => <div key={i} className="h-12 bg-muted/50 rounded-xl animate-pulse" />)}
            </div>
          ) : guests.length === 0 ? (
            <div className="text-center py-8">
              <Users className="w-8 h-8 text-muted-foreground/40 mx-auto mb-2" />
              <p className="text-sm text-muted-foreground">No registrations yet.</p>
            </div>
          ) : (
            <div className="space-y-1">
              {guests.slice(0, 8).map((g, i) => {
                const name = g.profile
                  ? `${g.profile.firstName} ${g.profile.lastName}`.trim()
                  : g.email;
                return (
                  <motion.div
                    key={g.id}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: i * 0.04 }}
                    className="flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-muted/40 transition-colors"
                  >
                    {g.profile?.avatar ? (
                      <img src={g.profile.avatar} alt={name} loading="lazy" className="w-8 h-8 rounded-full object-cover flex-shrink-0" />
                    ) : (
                      <div className="w-8 h-8 rounded-full bg-secondary flex items-center justify-center text-xs font-semibold text-foreground flex-shrink-0">
                        {name[0]?.toUpperCase()}
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-foreground truncate">{name}</p>
                      <p className="text-[11px] text-muted-foreground truncate">{g.profile?.company ?? g.email}</p>
                    </div>
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium border ${
                      g.checkedIn                   ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400' :
                      g.status === 'WAITLISTED'     ? 'border-amber-500/30 bg-amber-500/10 text-amber-400' :
                      'border-border text-muted-foreground'
                    }`}>
                      {g.checkedIn ? 'Checked In' : g.status}
                    </span>
                  </motion.div>
                );
              })}
              {totalGuests > 8 && (
                <p className="text-xs text-muted-foreground text-center pt-2">
                  +{totalGuests - 8} more ·{' '}
                  <Link to={`/organizer/events/${id}/guests`} className="text-primary hover:underline">View all</Link>
                </p>
              )}
            </div>
          )}
        </Surface>

      </div>

      <Dialog open={confirmRemoveCover} onOpenChange={(open) => { if (!open && !coverUploading) setConfirmRemoveCover(false); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Remove cover image?</DialogTitle>
            <DialogDescription>
              This will remove the cover image from your event page. You can upload a new cover image at any time.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={() => setConfirmRemoveCover(false)} disabled={coverUploading}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={coverUploading}
              onClick={async () => {
                await handleRemoveCover();
                setConfirmRemoveCover(false);
              }}
            >
              {coverUploading ? 'Removing…' : 'Remove cover'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default OrgEventDetail;
