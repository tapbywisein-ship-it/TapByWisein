import { Fragment, ReactNode, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Logo } from '@/components/Logo';
import { ThemeToggle, NavbarThemeToggle } from '@/components/ThemeToggle';
import { InstallPrompt } from '@/components/InstallPrompt';
import { AppBackgroundGrid } from '@/components/AppBackgroundGrid';
import { useAppStore } from '@/store/appStore';
import { NotificationBell } from '@/components/NotificationBell';
import { SidebarSearchButton } from '@/components/SidebarSearchButton';
import { useUnreadMessageCount } from '@/hooks/useMessages';
import { VerifyEmailBanner } from '@/components/VerifyEmailBanner';
import { Button } from '@/components/ui/button';
import { SignOutConfirmDialog } from '@/components/SignOutConfirmDialog';
import { SearchDialog } from '@/components/SearchDialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Calendar, Scan, User as UserIcon,
  LogOut, Plus, Search, Trophy, Users, QrCode, MessageCircle, Ticket,
  Building2, Boxes, X, Menu, Crown, LayoutDashboard, CalendarDays,
  type LucideIcon,
} from 'lucide-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/services/api';
import { useSocket } from '@/lib/socket';

// Left-sidebar nav (desktop). `badge` keys map to the live unread/pending counts.
const navItems: Array<{ label: string; icon: LucideIcon; path: string; badge?: 'connect' | 'messages' }> = [
  { label: 'Dashboard',     icon: LayoutDashboard, path: '/dashboard' },
  { label: 'Events',        icon: Calendar,        path: '/events' },
  { label: 'My Calendars',  icon: CalendarDays,    path: '/my-calendar' },
  // TEMP DISABLED: Connect, Connections, Communities, Messages pages
  // { label: 'Connect',       icon: Scan,            path: '/connect',        badge: 'connect' as const },
  // { label: 'Messages',      icon: MessageCircle,   path: '/messages',       badge: 'messages' as const },
  // { label: 'Connections',   icon: Users,           path: '/connections' },
  // { label: 'Communities',   icon: Boxes,           path: '/communities' },
  { label: 'My Tickets',    icon: Ticket,          path: '/my-tickets' },
  { label: 'FK Score',      icon: Trophy,          path: '/gamification' },
  { label: 'Tap Card',      icon: QrCode,          path: '/apply-card' },
  // TEMP DISABLED: Plans page, re-enable when paid plans launch
  // { label: 'Plans',         icon: Crown,         path: '/pricing' },
  // TEMP MOVED: Profile now lives in the bottom account menu
  // { label: 'Profile',       icon: UserIcon,      path: '/profile' },
];

// Four primary tabs; everything else lives in the "More" sheet (same navItems
// as the desktop sidebar), so 6+ tabs never overflow the bar again.
// Home comes first, as in the organizer bar, so the Dashboard is one tap away;
// Communities is in More.
const bottomNav = [
  { label: 'Home', icon: LayoutDashboard, path: '/dashboard' },
  { label: 'Events', icon: Calendar, path: '/events' },
  // My Tickets holds the QR ticket shown at the door, so keep it one tap away on phones.
  { label: 'My Tickets', icon: Ticket, path: '/my-tickets' },
  // { label: 'Connect', icon: Scan, path: '/connect' },
];

export const AppLayout = ({ children }: { children: ReactNode }) => {
  // Mount the realtime socket once for the whole attendee shell so connection /
  // message / notification events refetch their queries on every page, not just
  // the Dashboard.
  useSocket();
  const location = useLocation();
  const navigate = useNavigate();
  const user = useAppStore((s) => s.user);
  const logout = useAppStore((s) => s.logout);
  const { data: unreadMessages = 0 } = useUnreadMessageCount();
  const { data: pendingRequests } = useQuery({
    queryKey: ['connections', 'pending-count'],
    queryFn: () => apiFetch<{ data: { received: unknown[] } }>('/connections/pending'),
    select: (res) => res.data.received.length,
    staleTime: 30_000,
  });
  const [searchOpen, setSearchOpen] = useState(false);

  const [moreOpen, setMoreOpen] = useState(false);
  const [signOutOpen, setSignOutOpen] = useState(false);

  const handleLogout = () => { logout(); navigate('/login'); };
  const handleSignOutConfirm = () => {
    handleLogout();
    setSignOutOpen(false);
  };
  const isOrganizer = user?.role === 'organizer';

  return (
    <div className="min-h-screen bg-background flex relative">
      <AppBackgroundGrid />
      {/* Desktop only — the mobile top bar below renders its own ThemeToggle */}
      <NavbarThemeToggle />
      {/* Skip to main content — keyboard/screen-reader bypass (WCAG 2.4.1) */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-[70] focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground"
      >
        Skip to content
      </a>

      {/* ── Desktop left sidebar — collapsed to icons, expands on hover ──── */}
      <aside className="group hidden md:flex flex-col w-16 hover:w-60 transition-[width] duration-200 ease-out overflow-hidden border-r border-border px-2 py-4 fixed h-full z-40 bg-background">
        <div className="mb-3 px-1"><Logo size="md" collapsible clickable={false} /></div>
        {/* TEMP: logo no longer links to /dashboard */}
        {/* <div className="mb-3 px-1"><Logo size="md" collapsible /></div> */}
        <nav className="flex-1 space-y-0.5 overflow-y-auto overflow-x-hidden" aria-label="Primary">
          {navItems.map((item, index) => {
            const active = location.pathname === item.path || location.pathname.startsWith(item.path + '/');
            const badge =
              item.badge === 'connect'
                ? pendingRequests ?? 0
                : item.badge === 'messages'
                ? unreadMessages
                : 0;
            return (
              <Fragment key={item.path}>
              <Link
                to={item.path}
                title={item.label}
                className={`flex items-center gap-3 px-3 py-2 rounded-md text-sm transition-colors ${
                  active
                    ? 'bg-accent text-primary font-medium border-l-2 border-primary'
                    : 'text-muted-foreground hover:text-primary hover:bg-primary/10'
                }`}
              >
                <span className="relative flex-shrink-0">
                  <item.icon className="w-5 h-5" />
                  {/* Collapsed: show unread as a dot on the icon. Expanded: the pill below. */}
                  {badge > 0 && (
                    <span className="group-hover:hidden absolute -top-1 -right-1 w-2 h-2 rounded-full bg-primary ring-2 ring-background" />
                  )}
                </span>
                <span className="flex-1 whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity">{item.label}</span>
                {badge > 0 && (
                  <span className="hidden group-hover:flex min-w-[18px] h-[18px] px-1 rounded-full bg-primary text-primary-foreground text-[10px] font-bold items-center justify-center">
                    {badge > 9 ? '9+' : badge}
                  </span>
                )}
              </Link>
              {/* Search sits right under Dashboard, so Dashboard stays at the top. */}
              {index === 0 && <SidebarSearchButton onClick={() => setSearchOpen(true)} />}
              </Fragment>
            );
          })}
          {/* "Become an organizer" is on the Profile page only. */}
          {isOrganizer && (
            <Link
              to="/organizer/dashboard"
              title="Organizer portal"
              className="flex items-center gap-3 px-3 py-2 rounded-md text-sm text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors"
            >
              <Building2 className="w-5 h-5 flex-shrink-0" />
              <span className="whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity">Organizer portal</span>
            </Link>
          )}
        </nav>
        <div className="pt-3 border-t border-border mt-auto">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label="Account menu"
                title={user?.name || 'Account'}
                className="w-full flex items-center gap-3 p-1.5 rounded-xl hover:bg-muted/80 transition-colors text-left outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <div className="w-9 h-9 rounded-full overflow-hidden bg-primary/20 flex items-center justify-center text-primary text-xs font-semibold border border-border flex-shrink-0 shadow-sm">
                  {user?.photoUrl ? (
                    <img src={user.photoUrl} alt="" className="w-full h-full object-cover" onError={(e) => { e.currentTarget.style.display = 'none'; e.currentTarget.parentElement!.textContent = user?.name?.[0]?.toUpperCase() || 'U'; }} />
                  ) : (
                    user?.name?.[0]?.toUpperCase() || 'U'
                  )}
                </div>
                <div className="flex-1 min-w-0 opacity-0 group-hover:opacity-100 transition-opacity">
                  <p className="text-sm font-semibold text-foreground truncate leading-tight">{user?.name || 'Account'}</p>
                </div>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="right" align="end" className="w-52 p-1.5 shadow-lg rounded-xl mb-1">
              <DropdownMenuItem
                onClick={() => navigate('/profile')}
                className="cursor-pointer gap-2.5 py-2 px-2.5 rounded-lg text-foreground hover:bg-muted"
              >
                <UserIcon className="w-4 h-4 text-muted-foreground" />
                <span className="text-sm font-medium">Profile</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator className="my-1" />
              <DropdownMenuItem
                onClick={() => setSignOutOpen(true)}
                className="cursor-pointer gap-2.5 py-2 px-2.5 rounded-lg text-destructive focus:text-destructive focus:bg-destructive/10"
              >
                <LogOut className="w-4 h-4" />
                <span className="text-sm font-medium">Sign out</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </aside>

      {/* ── Main column ───────────────────────────────────── */}
      <div className="flex-1 md:ml-16 min-h-screen min-w-0 flex flex-col relative z-10">
        <VerifyEmailBanner />

        {/* ── Mobile top bar (md:hidden) ────────────────────── */}
        <header className="md:hidden sticky top-0 z-40 bg-background/80 backdrop-blur-md border-b border-border">
          <div className="h-14 px-4 flex items-center justify-between gap-3">
            <Logo size="md" clickable={false} />
            {/* TEMP: logo no longer links to /dashboard */}
            {/* <Logo size="md" /> */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                aria-label="Search"
                className="inline-flex w-9 h-9 items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              >
                <Search className="w-4 h-4" />
              </button>
              <ThemeToggle />
              {/* TEMP DISABLED: Messages page */}
              {/* <Link
                to="/messages"
                aria-label="Messages"
                className="relative inline-flex w-9 h-9 items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              >
                <MessageCircle className="w-4 h-4" />
                {unreadMessages > 0 && (
                  <span className="absolute top-1 right-1 min-w-[14px] h-[14px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center leading-none">
                    {unreadMessages > 9 ? '9+' : unreadMessages}
                  </span>
                )}
              </Link> */}
              <NotificationBell />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="Account menu"
                    className="ml-1 w-9 h-9 rounded-full overflow-hidden bg-muted flex items-center justify-center text-foreground text-sm font-semibold border border-border"
                  >
                    {user?.photoUrl ? (
                      <img src={user.photoUrl} alt="" className="w-full h-full object-cover" />
                    ) : (
                      user?.name?.[0]?.toUpperCase() || 'U'
                    )}
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56 p-1.5 rounded-2xl bg-white dark:bg-zinc-950 border border-border shadow-lg ring-1 ring-black/5 dark:ring-white/10">
                  <DropdownMenuLabel className="flex flex-col gap-0.5 px-2.5 py-2">
                    <span className="text-sm font-semibold text-foreground truncate">{user?.name || 'Member'}</span>
                    <span className="text-xs text-foreground/70 font-medium">
                      FK Score · <span className="text-primary font-semibold">{user?.fkScore ?? 0}</span>
                    </span>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator className="my-1 bg-border" />
                  <DropdownMenuItem asChild className="rounded-xl px-2.5 py-2 cursor-pointer gap-2.5 font-medium text-foreground">
                    <Link to="/profile"><UserIcon className="w-4 h-4 text-foreground/70" /> Profile</Link>
                  </DropdownMenuItem>
                  {/* TEMP DISABLED: Connections & Communities pages */}
                  {/* <DropdownMenuItem asChild className="rounded-xl px-2.5 py-2 cursor-pointer gap-2.5 font-medium text-foreground">
                    <Link to="/connections"><Users className="w-4 h-4 text-foreground/70" /> Connections</Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild className="rounded-xl px-2.5 py-2 cursor-pointer gap-2.5 font-medium text-foreground">
                    <Link to="/communities"><Boxes className="w-4 h-4 text-foreground/70" /> Communities</Link>
                  </DropdownMenuItem> */}
                  <DropdownMenuItem asChild className="rounded-xl px-2.5 py-2 cursor-pointer gap-2.5 font-medium text-foreground">
                    <Link to="/my-tickets"><Ticket className="w-4 h-4 text-foreground/70" /> My Tickets</Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild className="rounded-xl px-2.5 py-2 cursor-pointer gap-2.5 font-medium text-foreground">
                    <Link to="/gamification"><Trophy className="w-4 h-4 text-foreground/70" /> Achievements</Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild className="rounded-xl px-2.5 py-2 cursor-pointer gap-2.5 font-medium text-foreground">
                    <Link to="/apply-card"><QrCode className="w-4 h-4 text-foreground/70" /> Tap Card</Link>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator className="my-1 bg-border" />
                  <DropdownMenuItem onSelect={() => setSignOutOpen(true)} className="rounded-xl px-2.5 py-2 cursor-pointer gap-2.5 font-medium text-destructive focus:text-destructive focus:bg-destructive/10">
                    <LogOut className="w-4 h-4" /> Sign out
                  </DropdownMenuItem>
                  {/* TEMP MOVED: Sign out now opens confirmation dialog */}
                  {/* <DropdownMenuItem onClick={handleLogout} className="text-destructive focus:text-destructive">
                    <LogOut className="w-4 h-4 mr-2" /> Sign out
                  </DropdownMenuItem> */}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </header>

        {/* ── Main content ──────────────────────────────────── */}
        <main id="main-content" className="flex-1 px-5 md:px-8 py-6 md:py-10 max-w-xwide w-full mx-auto pb-24 md:pb-10">
          {children}
        </main>
      </div>

      {/* ── Install prompt (PWA) ──────────────────────────── */}
      <InstallPrompt />

      {/* ── Mobile bottom nav ─────────────────────────────── */}
      <nav
        aria-label="Primary"
        className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-background/95 backdrop-blur-md border-t border-border shadow-[0_-4px_16px_rgba(0,0,0,0.04)] dark:shadow-[0_-4px_16px_rgba(0,0,0,0.2)]"
        style={{ paddingBottom: 'max(env(safe-area-inset-bottom), 6px)' }}
      >
        <div className="flex items-center justify-around px-1 py-1 max-w-md mx-auto">
          {bottomNav.map((item) => {
            const active = location.pathname === item.path || location.pathname.startsWith(item.path + '/');
            const badge = item.path === '/connect' && pendingRequests ? pendingRequests : 0;
            return (
              <Link
                key={item.path}
                to={item.path}
                className={`flex flex-col items-center justify-center min-w-[56px] min-h-[48px] py-1 px-2 rounded-xl transition-all ${
                  active ? 'text-primary font-semibold' : 'text-muted-foreground hover:text-foreground active:scale-95'
                }`}
              >
                <div className="relative">
                  <item.icon
                    className={`w-5 h-5 transition-transform ${active ? 'scale-110 text-primary' : 'text-muted-foreground'}`}
                  />
                  {badge > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[9px] font-bold text-primary-foreground">
                      {badge > 9 ? '9+' : badge}
                    </span>
                  )}
                </div>
                <span className="text-[10px] mt-0.5 leading-none tracking-tight">
                  {item.label}
                </span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-label="More navigation"
            className="flex flex-col items-center justify-center min-w-[56px] min-h-[48px] py-1 px-2 rounded-xl text-muted-foreground hover:text-foreground active:scale-95 transition-all"
          >
            <Menu className="w-5 h-5" />
            <span className="text-[10px] mt-0.5 leading-none tracking-tight">More</span>
          </button>
        </div>
      </nav>

      {/* Mobile "More" sheet — the full nav (same items as the desktop sidebar) */}
      {moreOpen && (
        <div className="md:hidden fixed inset-0 z-[60]" onClick={() => setMoreOpen(false)}>
          <div className="absolute inset-0 bg-background/70 backdrop-blur-sm" aria-hidden />
          <div
            className="absolute bottom-0 left-0 right-0 max-h-[85dvh] overflow-y-auto rounded-t-2xl border-t border-border bg-card shadow-card p-4"
            style={{ paddingBottom: 'max(env(safe-area-inset-bottom), 16px)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <p className="text-sm font-semibold">Menu</p>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                aria-label="Close menu"
                className="inline-flex w-8 h-8 items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-muted"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {navItems.map((item) => {
                const active = location.pathname === item.path;
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    onClick={() => setMoreOpen(false)}
                    className={`flex flex-col items-center gap-1.5 rounded-xl border py-3 px-2 text-center transition-colors ${
                      active
                        ? 'border-primary/40 bg-accent text-primary'
                        : 'border-border text-muted-foreground hover:text-foreground hover:bg-muted'
                    }`}
                  >
                    <item.icon className="w-5 h-5" />
                    <span className="text-[11px] font-medium leading-tight">{item.label}</span>
                  </Link>
                );
              })}
              <Link
                to="/profile"
                onClick={() => setMoreOpen(false)}
                className={`flex flex-col items-center gap-1.5 rounded-xl border py-3 px-2 text-center transition-colors ${
                  location.pathname === '/profile'
                    ? 'border-primary/40 bg-accent text-primary'
                    : 'border-border text-muted-foreground hover:text-foreground hover:bg-muted'
                }`}
              >
                <UserIcon className="w-5 h-5" />
                <span className="text-[11px] font-medium leading-tight">Profile</span>
              </Link>
            </div>
            <div className="mt-3 pt-3 border-t border-border flex items-center justify-between">
              <ThemeToggle />
              <button
                type="button"
                onClick={() => { setMoreOpen(false); setSignOutOpen(true); }}
                className="inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              >
                <LogOut className="w-4 h-4" /> Sign out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Global search (shared with the organizer layout) ── */}
      <SearchDialog open={searchOpen} onClose={() => setSearchOpen(false)} />

      {/* ── Sign out confirmation dialog ───────────────────── */}
      <SignOutConfirmDialog
        open={signOutOpen}
        onOpenChange={setSignOutOpen}
        onConfirm={handleSignOutConfirm}
      />
    </div>
  );
};
