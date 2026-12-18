import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { AlertTriangle, Calendar, CheckCircle2, Loader2, MapPin, XCircle } from 'lucide-react';
import { Surface } from '@/components/Surface';
import { Logo } from '@/components/Logo';
import { Button } from '@/components/ui/button';
import { AppBackgroundGrid } from '@/components/AppBackgroundGrid';
import { NavbarThemeToggle } from '@/components/ThemeToggle';
import { eventsService } from '@/services/events.service';

type AttendanceCheckData = Awaited<ReturnType<typeof eventsService.getAttendanceCheck>>['data'];

const AttendanceCheckPage = () => {
  const { token } = useParams<{ token: string }>();
  const [searchParams] = useSearchParams();
  const initialResponse = searchParams.get('response');

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [info, setInfo] = useState<AttendanceCheckData | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<{
    confirmed: boolean;
    message: string;
    waitlistPromoted?: boolean;
  } | null>(null);
  const autoConfirmedRef = useRef(false);

  const submitChoice = async (choice: 'attending' | 'not_attending', silentToast = false) => {
    if (!token) return;
    setSubmitting(true);
    try {
      const res = await eventsService.respondAttendanceCheck(token, choice);
      setOutcome({
        confirmed: res.data.attendanceConfirmed,
        message: res.data.message,
        waitlistPromoted: res.data.waitlistPromoted,
      });
      setInfo((prev) =>
        prev
          ? {
              ...prev,
              status: res.data.status as AttendanceCheckData['status'],
              attendanceConfirmed: res.data.attendanceConfirmed,
            }
          : prev
      );
      if (!silentToast) {
        toast.success(
          choice === 'attending' ? 'Attendance confirmed!' : 'Spot released — host notified.'
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to submit response';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => {
    if (!token) {
      setErrorMsg('Invalid attendance link.');
      setLoading(false);
      return;
    }

    let cancelled = false;
    eventsService
      .getAttendanceCheck(token)
      .then((res) => {
        if (cancelled) return;
        const data = res.data;
        setInfo(data);
        setLoading(false);

        if (
          initialResponse === 'attending' &&
          !autoConfirmedRef.current &&
          data.status !== 'CANCELLED' &&
          data.attendanceConfirmed !== true
        ) {
          autoConfirmedRef.current = true;
          void submitChoice('attending', true);
        } else if (data.attendanceConfirmed === true) {
          setOutcome({
            confirmed: true,
            message: "Thanks for confirming! We look forward to seeing you today.",
          });
        } else if (data.attendanceConfirmed === false || data.status === 'CANCELLED') {
          setOutcome({
            confirmed: false,
            message: 'Your spot has been released and the host has been notified.',
          });
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(err instanceof Error ? err.message : 'Attendance link not found or expired.');
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const ev = info?.event;
  const formattedDate = ev
    ? new Date(ev.startDate).toLocaleString('en-IN', {
        dateStyle: 'full',
        timeStyle: 'short',
        timeZone: ev.timezone || 'Asia/Kolkata',
      })
    : '';
  const locationLabel = ev
    ? ev.locationType === 'VIRTUAL'
      ? 'Online'
      : [ev.address, ev.city, ev.country].filter(Boolean).join(', ') || 'In person'
    : '';

  return (
    <div className="min-h-screen bg-background relative overflow-x-hidden">
      <AppBackgroundGrid />
      <header className="relative z-10 mx-auto flex w-full max-w-4xl items-center justify-between px-6 py-5">
        <Logo size="md" />
        <NavbarThemeToggle />
      </header>
      <main className="relative z-10 mx-auto w-full max-w-md px-6 pb-16 pt-4">
        <Surface padding="lg" className="text-center space-y-5">
          {loading ? (
            <div className="py-8">
              <Loader2 className="mx-auto mb-3 h-8 w-8 animate-spin text-primary" />
              <p className="text-sm text-muted-foreground">Loading your event attendance check…</p>
            </div>
          ) : errorMsg && !info ? (
            <div className="space-y-4 py-4">
              <AlertTriangle className="mx-auto h-10 w-10 text-amber-500" />
              <div className="space-y-1">
                <h1 className="text-xl font-semibold text-foreground">Link unavailable</h1>
                <p className="text-sm text-muted-foreground">{errorMsg}</p>
              </div>
              <Button asChild className="w-full">
                <Link to="/events">Browse Events</Link>
              </Button>
            </div>
          ) : (
            <>
              <div className="space-y-1.5">
                {outcome?.confirmed === true ? (
                  <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" />
                ) : outcome?.confirmed === false ? (
                  <XCircle className="mx-auto h-12 w-12 text-muted-foreground" />
                ) : (
                  <Calendar className="mx-auto h-11 w-11 text-primary" />
                )}

                <h1 className="text-2xl font-semibold text-foreground pt-1">
                  {outcome?.confirmed === true
                    ? "You're confirmed!"
                    : outcome?.confirmed === false
                      ? 'Spot released'
                      : initialResponse === 'not_attending'
                        ? "Can't make it today?"
                        : 'Event-day attendance check'}
                </h1>

                {ev && (
                  <p className="text-sm text-muted-foreground">
                    Hi <span className="font-medium text-foreground">{info?.attendeeName}</span>,{' '}
                    {outcome
                      ? outcome.message
                      : `please confirm whether you are attending ${ev.title} today.`}
                  </p>
                )}
              </div>

              {ev && (
                <div className="rounded-xl border border-border/70 bg-muted/40 p-4 text-left space-y-2 text-xs">
                  <p className="text-sm font-semibold text-foreground">{ev.title}</p>
                  <p className="flex items-center gap-2 text-muted-foreground">
                    <Calendar className="w-3.5 h-3.5 shrink-0 text-primary" />
                    <span>{formattedDate}</span>
                  </p>
                  <p className="flex items-center gap-2 text-muted-foreground">
                    <MapPin className="w-3.5 h-3.5 shrink-0 text-primary" />
                    <span>{locationLabel}</span>
                  </p>
                </div>
              )}

              {!outcome && info?.status !== 'CANCELLED' && (
                <div className="flex flex-col gap-2.5 pt-1">
                  {initialResponse === 'not_attending' ? (
                    <>
                      <Button
                        variant="destructive"
                        disabled={submitting}
                        onClick={() => submitChoice('not_attending')}
                      >
                        {submitting ? (
                          <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        ) : null}
                        Confirm I'm Not Attending (Release Spot)
                      </Button>
                      <Button
                        variant="outline"
                        disabled={submitting}
                        onClick={() => submitChoice('attending')}
                      >
                        Actually, Yes — I'm Attending
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button disabled={submitting} onClick={() => submitChoice('attending')}>
                        {submitting ? (
                          <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        ) : null}
                        Yes, I'm Attending
                      </Button>
                      <Button
                        variant="outline"
                        disabled={submitting}
                        onClick={() => submitChoice('not_attending')}
                      >
                        No, Can't Make It (Notify Host)
                      </Button>
                    </>
                  )}
                </div>
              )}

              {outcome && ev && (
                <div className="flex flex-col gap-2 pt-1">
                  <Button asChild>
                    <Link to={`/e/${ev.id}`}>View Event Page</Link>
                  </Button>
                  {outcome.confirmed && info?.status !== 'CANCELLED' && (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={submitting}
                      onClick={() => submitChoice('not_attending')}
                      className="text-xs text-muted-foreground hover:text-destructive"
                    >
                      Plans changed? Release my spot instead
                    </Button>
                  )}
                </div>
              )}
            </>
          )}
        </Surface>
      </main>
    </div>
  );
};

export default AttendanceCheckPage;
