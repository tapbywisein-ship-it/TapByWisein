import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { Calendar, CalendarPlus, MapPin, QrCode, Ticket as TicketIcon, FileText, AlertCircle } from 'lucide-react';
import { PortalLayout } from '@/components/PortalLayout';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { LoadingSkeleton } from '@/components/LoadingSkeleton';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { useMyRegistrations, useCancelRegistration } from '@/hooks/useEvents';
import type { EventRegistration } from '@/services/events.service';
import { formatINR } from '@/lib/currency';
import { downloadIcs } from '@/lib/calendar';
import { hasEventEnded } from '@/lib/eventCountdown';
import { openInvoice } from '@/services/payments.service';
import { toast } from 'sonner';

type Tab = 'all' | 'upcoming' | 'attended' | 'cancelled';

const STATUS_LABEL: Record<string, { label: string; className: string }> = {
  REGISTERED: { label: 'Registered', className: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' },
  WAITLISTED: { label: 'Waitlisted', className: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300' },
  PENDING_APPROVAL: { label: 'Pending approval', className: 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300' },
  ATTENDED: { label: 'Attended', className: 'bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300' },
  CANCELLED: { label: 'Cancelled', className: 'bg-muted text-muted-foreground' },
};

const fmtDate = (iso?: string) =>
  iso
    ? new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })
    : 'TBD';

const MyTickets = () => {
  const { data, isLoading, isError, refetch } = useMyRegistrations(1, 100);
  const cancel = useCancelRegistration();
  const [tab, setTab] = useState<Tab>('all');
  const [qrFor, setQrFor] = useState<EventRegistration | null>(null);

  const registrations = data?.registrations ?? [];

  const grouped = useMemo(() => {
    const upcoming: EventRegistration[] = [];
    const attended: EventRegistration[] = [];
    const cancelled: EventRegistration[] = [];
    for (const r of registrations) {
      if (r.status === 'CANCELLED') cancelled.push(r);
      else if (r.status === 'ATTENDED' || r.checkedIn) attended.push(r);
      // Event is over and wasn't checked in: keep under "All", not "Upcoming".
      else if (!hasEventEnded(r.event)) upcoming.push(r);
    }
    return { all: registrations, upcoming, attended, cancelled };
  }, [registrations]);

  const list = grouped[tab];

  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: 'all', label: 'All', count: grouped.all.length },
    { key: 'upcoming', label: 'Upcoming', count: grouped.upcoming.length },
    { key: 'attended', label: 'Attended', count: grouped.attended.length },
    { key: 'cancelled', label: 'Cancelled', count: grouped.cancelled.length },
  ];

  return (
    <PortalLayout>
      <div className="max-w-3xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-foreground">My Tickets</h1>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            Every event you've registered for, with your QR ticket ready anytime.
          </p>
        </div>

        {isError && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            <span className="flex items-center gap-2.5">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              Failed to load tickets. Check your connection and try again.
            </span>
            <button onClick={() => refetch()} className="shrink-0 text-xs font-medium underline underline-offset-2 hover:opacity-80">
              Retry
            </button>
          </div>
        )}

        {/* Tabs */}
        {/* On phones the 4 tabs share the width with smaller text and padding, so
            all of them show (they needed ~390px of a 343px row and the last one
            was cut off). overflow-x-auto stays as a fallback for very small
            screens, so the page itself never scrolls sideways. */}
        <div className="flex items-center gap-0.5 sm:gap-1 border-b border-border overflow-x-auto">
          {tabs.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`flex-1 sm:flex-none shrink-0 whitespace-nowrap px-1.5 sm:px-4 py-2 text-[13px] sm:text-sm font-medium -mb-px border-b-2 transition-colors ${
                tab === t.key
                  ? 'border-primary text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              {t.label}
              <span className="ml-1 sm:ml-1.5 text-[11px] sm:text-xs text-muted-foreground">{t.count}</span>
            </button>
          ))}
        </div>

        {isLoading ? (
          <LoadingSkeleton count={3} itemClassName="h-28" />
        ) : list.length === 0 ? (
          <div className="text-center py-16 space-y-3">
            <TicketIcon className="w-10 h-10 text-muted-foreground/40 mx-auto" />
            <p className="text-foreground font-medium">
              {tab === 'all' ? 'No tickets yet.' : `No ${tab} tickets.`}
            </p>
            <Button asChild variant="outline">
              <Link to="/discover">Discover events</Link>
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            {list.map((r) => {
              const ev = r.event;
              const isApprovedToPay =
                r.status === 'PENDING_APPROVAL' &&
                (r.paymentStatus === 'CREATED' || r.paymentStatus === 'FAILED');
              const status = isApprovedToPay
                ? {
                    label: 'Approved — pay to confirm',
                    className: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
                  }
                : (STATUS_LABEL[r.status] ?? {
                    label: r.status,
                    className: 'bg-muted text-muted-foreground',
                  });
              const paid = r.amountPaid && Number(r.amountPaid) > 0;
              return (
                <div
                  key={r.id}
                  className="rounded-2xl border border-border bg-card p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 sm:gap-4"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Link
                        to={ev ? `/e/${ev.id}` : '#'}
                        className="font-semibold text-foreground hover:underline truncate"
                      >
                        {ev?.title ?? 'Event'}
                      </Link>
                      <Badge variant="secondary" className={status.className}>
                        {status.label}
                      </Badge>
                    </div>
                    <p className="text-sm text-muted-foreground flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5" /> {fmtDate(ev?.startDate)}
                    </p>
                    {ev && (ev.city || ev.address) && (
                      <p className="text-sm text-muted-foreground flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5" /> {ev.city || ev.address}
                      </p>
                    )}
                    <p className="text-xs text-muted-foreground">
                      {r.ticketTierName ? `${r.ticketTierName} · ` : ''}
                      {paid ? formatINR(Number(r.amountPaid)) : 'Free'}
                      {r.paymentStatus === 'REFUNDED' ? ' · Refunded' : ''}
                    </p>
                  </div>

                  <div className="flex flex-row flex-wrap sm:flex-col items-center sm:items-end gap-2 w-full sm:w-auto shrink-0 pt-2.5 sm:pt-0 border-t sm:border-t-0 border-border/60">
                    {tab !== 'cancelled' && isApprovedToPay && ev && (
                      <Button size="sm" asChild>
                        <Link to={`/e/${ev.slug ?? ev.id}`}>
                          <TicketIcon className="w-4 h-4 mr-1.5" /> Pay now
                        </Link>
                      </Button>
                    )}
                    {tab !== 'cancelled' && (r.status === 'REGISTERED' || r.status === 'ATTENDED') && (
                      <Button size="sm" variant="outline" onClick={() => setQrFor(r)}>
                        <QrCode className="w-4 h-4 mr-1.5" /> Ticket
                      </Button>
                    )}
                    {tab === 'upcoming' && ev && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          downloadIcs(
                            {
                              title: ev.title,
                              description: ev.description ?? undefined,
                              start: ev.startDate,
                              end: ev.endDate,
                              location:
                                ev.locationType === 'VIRTUAL'
                                  ? ev.meetingUrl ?? 'Online'
                                  : [ev.address, ev.city, ev.country].filter(Boolean).join(', ') || undefined,
                              url: `${window.location.origin}/e/${ev.id}`,
                            },
                            `${ev.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.ics`
                          )
                        }
                      >
                        <CalendarPlus className="w-4 h-4 mr-1.5" /> Calendar
                      </Button>
                    )}
                    {paid && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          openInvoice(r.id).catch((e) =>
                            toast.error(e instanceof Error ? e.message : 'Could not open invoice')
                          )
                        }
                      >
                        <FileText className="w-4 h-4 mr-1.5" /> Invoice
                      </Button>
                    )}
                    {tab === 'upcoming' && (
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive">
                            Cancel
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Cancel this registration?</AlertDialogTitle>
                            <AlertDialogDescription>
                              {paid
                                ? 'Your paid ticket will be refunded to the original payment method. This frees your spot for the waitlist.'
                                : 'This frees your spot for anyone on the waitlist. You can register again later if seats remain.'}
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Keep it</AlertDialogCancel>
                            <AlertDialogAction
                              onClick={() => ev && cancel.mutate(ev.id)}
                              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                            >
                              Cancel registration
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* QR ticket dialog — encodes reg:<id> exactly as the organizer scanner expects. */}
      <Dialog open={!!qrFor} onOpenChange={(o) => !o && setQrFor(null)}>
        <DialogContent className="max-w-xs">
          <DialogHeader>
            <DialogTitle>{qrFor?.event?.title ?? 'Your ticket'}</DialogTitle>
            <DialogDescription>Show this at check-in to be marked attended.</DialogDescription>
          </DialogHeader>
          {qrFor && (
            <div className="flex flex-col items-center gap-3 py-2">
              <div className="bg-white p-3 rounded-lg">
                <QRCodeSVG value={`reg:${qrFor.id}`} size={200} />
              </div>
              <p className="text-xs text-muted-foreground">{fmtDate(qrFor.event?.startDate)}</p>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </PortalLayout>
  );
};

export default MyTickets;
