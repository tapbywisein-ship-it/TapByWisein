import { OrganizerLayout } from '@/components/OrganizerLayout';
import { PeopleYouMayKnow } from '@/components/PeopleYouMayKnow';
import { OrganizerEventRow } from '@/components/OrganizerEventRow';
import { AnimatedCounter } from '@/components/AnimatedCounter';
import { Surface } from '@/components/Surface';
import { Button } from '@/components/ui/button';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Calendar,
  Users,
  Zap,
  BarChart3,
  Plus,
  ChevronRight,
  AlertCircle,
  IndianRupee,
  CheckCircle2,
  Circle,
  TrendingUp,
  Loader2,
  ArrowRight,
} from 'lucide-react';
import { useOrgDashboard, useMyOrgEvents } from '@/hooks/useOrganizer';
import { useMyProfile } from '@/hooks/useProfile';
import { profileSetupChecklist } from '@/lib/profileCompletion';
import { useAppStore } from '@/store/appStore';
import { formatAmount as formatINR } from '@/lib/currency';

const ORGANIZER_QUICK_ACTIONS = [
  { label: 'Create new event',   to: '/organizer/events/create', icon: Plus,        desc: 'Publish a new meetup or conference' },
  { label: 'View attendees',      to: '/organizer/attendees',     icon: Users,       desc: 'Manage registrations & check-ins' },
  { label: 'Manage leads',        to: '/organizer/leads',         icon: BarChart3,   desc: 'Review networking connections' },
  { label: 'Payouts & earnings',  to: '/organizer/payouts',       icon: IndianRupee, desc: 'Track ticket sales & payments' },
] as const;

/* ── dashboard ───────────────────────────────────────────────────────── */
const OrganizerDashboard = () => {
  const user = useAppStore((s) => s.user);
  const displayName = user?.name || user?.username || user?.email?.split('@')[0] || 'Organizer';
  const { data: stats, isLoading: statsLoading, isError } = useOrgDashboard();
  const { data: eventsData, isLoading: eventsLoading } = useMyOrgEvents(1, 4);
  const { data: profileData, isLoading: profileLoading } = useMyProfile();

  const isLoading = statsLoading || eventsLoading || profileLoading;
  const events = (eventsData?.events ?? stats?.recentEvents ?? []).slice(0, 4);
  const trend = stats?.registrationTrend ?? [];
  const profile = profileData?.profile;

  // Same 4 Profile Setup tasks and rules as the attendee Dashboard.
  const checklistItems = profileSetupChecklist(profile);

  const completedCount = checklistItems.filter((i) => i.done).length;
  const totalCount = checklistItems.length;
  const allDone = completedCount === totalCount;
  const profileLoaded = !isLoading;

  const fade = (delay = 0) => ({
    initial: { opacity: 0, y: 8 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.2, delay },
  });

  return (
    <OrganizerLayout>
      <div className="space-y-3.5 sm:space-y-6 pb-4 sm:pb-8">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl md:text-3xl font-semibold text-foreground tracking-tight break-words">
              Welcome back, <span className="font-bold text-[#1981FE]">{displayName}</span>
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">Your event performance at a glance</p>
          </div>
          <Button asChild size="sm" className="h-8.5 sm:h-9 px-3.5 sm:px-4 text-xs sm:text-sm rounded-lg sm:rounded-xl shrink-0 font-medium w-fit self-start sm:self-auto shadow-xs">
            <Link to="/organizer/events/create">
              <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4 mr-1.5" /> New Event
            </Link>
          </Button>
        </div>

        {/* Error banner */}
        {isError && (
          <div className="flex items-center gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs sm:text-sm text-destructive">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            Failed to load dashboard data. Check your connection and refresh.
          </div>
        )}

        {/* Stats grid */}
        <motion.div {...fade(0)} className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-3">
          {([
            { label: 'Total Events',   value: stats?.totalEvents   ?? 0, icon: Calendar,     fmt: (v: number) => String(v) },
            { label: 'Upcoming',       value: stats?.upcomingEvents ?? 0, icon: Zap,          fmt: (v: number) => String(v) },
            { label: 'Attendees',      value: stats?.totalAttendees ?? 0, icon: Users,        fmt: (v: number) => String(v) },
            { label: 'Revenue',        value: stats?.totalRevenue   ?? 0, icon: IndianRupee,  fmt: (v: number) => formatINR(v) },
            { label: 'Check-In Rate',  value: stats?.checkInRate    ?? 0, icon: CheckCircle2, fmt: (v: number) => `${v}%` },
            { label: 'Leads',          value: stats?.totalLeads     ?? 0, icon: BarChart3,    fmt: (v: number) => String(v) },
          ] as const).map(({ label, value, icon: Icon, fmt }) => (
            <Surface key={label} padding="none" className="text-center p-2.5 sm:p-4 rounded-xl sm:rounded-2xl flex flex-col justify-center min-h-[76px] sm:min-h-[92px]">
              <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-muted-foreground mx-auto mb-1 sm:mb-1.5" />
              {isLoading ? (
                <div className="h-5 sm:h-7 bg-muted/50 rounded animate-pulse mb-1 mx-auto w-10 sm:w-12" />
              ) : (
                <p className="text-lg sm:text-2xl font-bold text-foreground mb-0.5 tracking-tight leading-none">{fmt(value)}</p>
              )}
              <p className="text-[10px] sm:text-[11px] text-muted-foreground font-medium mt-0.5">{label}</p>
            </Surface>
          ))}
        </motion.div>

        {/* Top Row: Profile Setup & Quick Actions */}
        <motion.div {...fade(0)} className={`grid grid-cols-1 ${!profileLoaded || !allDone ? 'md:grid-cols-2' : 'max-w-md'} gap-2.5 sm:gap-4`}>
          {/* Profile Setup Card - stable layout during loading to prevent Quick Actions jump */}
          {!allDone && (
            <div className="h-full">
              {!profileLoaded ? (
                <Surface className="p-3 sm:p-5 border border-border shadow-sm rounded-xl sm:rounded-2xl space-y-3 bg-card h-full animate-pulse flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <div className="h-4 w-24 bg-muted/60 rounded" />
                      <div className="h-4 w-20 bg-muted/60 rounded-full" />
                    </div>
                    <div className="h-px bg-border/60 mb-3" />
                    <div className="space-y-2 py-1">
                      <div className="h-5 bg-muted/40 rounded w-3/4" />
                      <div className="h-5 bg-muted/40 rounded w-2/3" />
                      <div className="h-5 bg-muted/40 rounded w-4/5" />
                    </div>
                  </div>
                  <div className="h-9 bg-muted/60 rounded-full mt-3" />
                </Surface>
              ) : (
                <Surface className="p-3 sm:p-5 border border-border shadow-sm rounded-xl sm:rounded-2xl space-y-2.5 sm:space-y-4 bg-card h-full flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between mb-2 sm:mb-3">
                      <div className="flex items-center gap-1.5 sm:gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-primary" />
                        <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-muted-foreground">Profile Setup</span>
                      </div>
                      <span className="text-[10px] sm:text-xs font-semibold px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                        {completedCount}/{totalCount} Completed
                      </span>
                    </div>
                    <div className="h-px bg-border/60 mb-2 sm:mb-3" />
                    {/* Scrollable list of pending items */}
                    <div className="max-h-36 sm:max-h-40 overflow-y-auto pr-1 space-y-1.5 sm:space-y-2.5">
                      {checklistItems.filter(i => !i.done).map((item, idx) => (
                        <div key={idx} className="flex items-center justify-between gap-2 text-xs py-0.5">
                          <div className="flex items-center gap-2 min-w-0">
                            <Circle className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-muted-foreground/40 flex-shrink-0" />
                            <span className="truncate text-xs sm:text-sm text-foreground font-medium">{item.label}</span>
                          </div>
                          <Link to={item.to} className="text-[11px] sm:text-xs font-semibold text-primary hover:underline flex-shrink-0">{item.action}</Link>
                        </div>
                      ))}
                    </div>
                  </div>
                  <Button asChild className="w-full bg-primary hover:bg-primary/90 text-primary-foreground font-semibold rounded-full h-8 sm:h-10 text-xs sm:text-sm shadow-sm mt-1.5 sm:mt-3">
                    <Link to="/profile" className="flex items-center justify-center gap-1.5">Complete profile <ArrowRight className="w-3.5 h-3.5" /></Link>
                  </Button>
                </Surface>
              )}
            </div>
          )}
          {/* Quick Actions Card */}
          <div className="h-full">
            {isLoading ? (
              <Surface className="p-3 sm:p-5 border border-border shadow-sm rounded-xl sm:rounded-2xl space-y-3 bg-card h-full animate-pulse">
                <div className="h-4 w-28 bg-muted/60 rounded mb-3" />
                <div className="space-y-2">
                  {[...Array(4)].map((_, i) => (
                    <div key={i} className="h-11 bg-muted/40 rounded-xl" />
                  ))}
                </div>
              </Surface>
            ) : (
              <Surface className="p-3 sm:p-5 border border-border shadow-sm rounded-xl sm:rounded-2xl space-y-2.5 sm:space-y-4 bg-card h-full flex flex-col justify-between">
                <div>
                  <span className="section-label block mb-1.5 sm:mb-3 font-semibold text-xs sm:text-sm text-foreground">Quick Actions</span>
                  <div className="space-y-1 sm:space-y-2">
                    {ORGANIZER_QUICK_ACTIONS.map(({ label, to, icon: Icon, desc }) => (
                      <Link key={to} to={to} className="flex items-center gap-2.5 sm:gap-3 px-2.5 sm:px-3 py-1.5 sm:py-2.5 rounded-lg sm:rounded-xl hover:bg-muted/60 transition-all border border-transparent hover:border-border/60 group">
                        <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center group-hover:bg-primary group-hover:text-primary-foreground transition-colors flex-shrink-0">
                          <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs sm:text-sm font-semibold text-foreground leading-tight group-hover:text-primary transition-colors">{label}</p>
                          <p className="text-[10px] sm:text-[11px] text-muted-foreground truncate mt-0.5">{desc}</p>
                        </div>
                        <ChevronRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-muted-foreground/50 group-hover:text-foreground group-hover:translate-x-0.5 transition-all flex-shrink-0" />
                      </Link>
                    ))}
                  </div>
                </div>
              </Surface>
            )}
          </div>
        </motion.div>

        {/* Second Row: Registration Analytics Graph */}
        <motion.div {...fade(0)} className="h-full">
          <Surface className="p-6 border border-border shadow-sm rounded-2xl bg-card">
            <div className="flex items-center justify-between mb-6 flex-wrap gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <TrendingUp className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-semibold text-foreground">Registration Analytics</h3>
                  <p className="text-[11px] sm:text-xs text-muted-foreground">Attendee signups over the last 7 days</p>
                </div>
              </div>
              <span className="text-[11px] sm:text-xs font-semibold px-2.5 sm:px-3 py-0.5 sm:py-1 rounded-full bg-primary/10 text-primary border border-primary/20 shrink-0">
                {trend.reduce((s, d) => s + d.count, 0)} Total Registrations
              </span>
            </div>
            {/* Placeholder for chart component */}
            {isLoading ? (
              <div className="h-44 bg-muted/30 rounded-xl animate-pulse" />
            ) : trend.length === 0 || trend.every((d) => d.count === 0) ? (
              <div className="h-44 flex flex-col items-center justify-center text-center gap-2 border border-dashed border-border/70 rounded-xl bg-muted/20">
                <TrendingUp className="w-8 h-8 text-muted-foreground/40" />
                <p className="text-muted-foreground">No registrations yet</p>
              </div>
            ) : (
              <div className="h-44">{/* Chart would be rendered here */}</div>
            )}
          </Surface>
        </motion.div>

        {/* Recent Events */}
        <motion.div {...fade(0)}>
          <Surface className="p-3 sm:p-5 border border-border shadow-sm rounded-xl sm:rounded-2xl bg-card">
            <div className="flex items-center justify-between mb-3 sm:mb-4">
              <h2 className="text-base sm:text-lg font-semibold text-foreground">Recent Events</h2>
              <Button asChild variant="outline" size="sm" className="h-7 sm:h-8 px-2.5 sm:px-3 text-[11px] sm:text-xs rounded-lg font-medium">
                <Link to="/events">
                  <Calendar className="w-3 h-3 sm:w-3.5 sm:h-3.5 mr-1" /> Browse Events
                </Link>
              </Button>
            </div>
            {isLoading ? (
              <div className="space-y-2">
                {[...Array(3)].map((_, i) => (
                  <div key={i} className="h-16 bg-muted/30 rounded-xl animate-pulse" />
                ))}
              </div>
            ) : events.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 text-center gap-2 border border-dashed border-border/70 rounded-xl bg-muted/20">
                <Calendar className="w-8 h-8 text-muted-foreground/40" />
                <p className="text-sm text-muted-foreground">No events yet</p>
                <Button asChild size="sm" className="mt-2 h-8 px-4 text-xs rounded-full font-medium">
                  <Link to="/events">Browse Events <ArrowRight className="w-3.5 h-3.5 ml-1" /></Link>
                </Button>
              </div>
            ) : (
              <>
                <div className="divide-y divide-border/60">
                  {events.map((event) => (
                    <OrganizerEventRow key={event.id} event={event} />
                  ))}
                </div>
                <div className="mt-3 sm:mt-4 pt-3 border-t border-border/60 flex justify-center">
                  <Button asChild variant="outline" size="sm" className="h-8 px-4 text-xs rounded-lg font-medium">
                    <Link to="/organizer/events">
                      View All Events <ArrowRight className="w-3.5 h-3.5 ml-1.5" />
                    </Link>
                  </Button>
                </div>
              </>
            )}
          </Surface>
        </motion.div>
      </div>
    </OrganizerLayout>
  );
};

export default OrganizerDashboard;
