import { useState, type ReactNode } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { Surface } from '@/components/Surface';
import { Button } from '@/components/ui/button';
import { PortalLayout } from '@/components/PortalLayout';
import { useCommunity, useToggleCommunityMembership, useDeleteCommunity } from '@/hooks/useCommunities';
import { CommunityFeed } from '@/components/CommunityFeed';
import { LeaveCommunityDialog } from '@/components/LeaveCommunityDialog';
import { DeleteCommunityDialog } from '@/components/DeleteCommunityDialog';
import { useAppStore } from '@/store/appStore';
import { useSeo } from '@/lib/useSeo';
import { Boxes, Users, Calendar, MapPin, Check, Plus, Sparkles, AlertCircle, Trash2, ArrowLeft } from 'lucide-react';

const CommunityPublicPage = () => {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const isAuthenticated = useAppStore((s) => s.isAuthenticated);
  const userId = useAppStore((s) => s.user?.id);
  const { data, isLoading, isError } = useCommunity(slug!);
  const toggle = useToggleCommunityMembership(slug!);
  const deleteMutation = useDeleteCommunity();
  // "Following" leaves on tap, so ask first. (Above the early returns: hooks rule.)
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Called before the early returns below so the hook order never changes.
  const community = data?.community;
  useSeo(
    community
      ? {
          title: community.name,
          description:
            community.description?.trim().slice(0, 160) ||
            `${community.name} - a community on TapByWisein.`,
          canonical: `/community/${slug}`,
          image: community.coverImage ?? community.avatar ?? undefined,
        }
      : {}
  );

  // Signed-in visitors get their portal chrome (sidebar/nav per role, like the
  // event page); anonymous visitors keep the minimal shareable shell.
  const wrap = (children: ReactNode) =>
    isAuthenticated ? (
      <PortalLayout>
        <div className="max-w-2xl mx-auto space-y-6 pb-24 md:pb-8">{children}</div>
      </PortalLayout>
    ) : (
      <div className="min-h-screen bg-background">
        <div className="max-w-2xl mx-auto px-5 py-8 md:py-12 space-y-6">
          <Link to="/" className="flex items-center gap-2 text-foreground font-semibold">
            <Sparkles className="w-4 h-4 text-primary" /> TapByWisein
          </Link>
          {children}
          <p className="text-center text-[11px] text-muted-foreground/70">Powered by TapByWisein</p>
        </div>
      </div>
    );

  if (isLoading) {
    return wrap(
      <div className="space-y-4 animate-pulse">
        <div className="h-32 rounded-2xl bg-muted/50" />
        <div className="h-24 rounded-xl bg-muted/50" />
      </div>
    );
  }

  if (isError || !data) {
    return wrap(
      <div className="text-center py-16">
        <AlertCircle className="w-10 h-10 text-muted-foreground/40 mx-auto mb-3" />
        <h1 className="text-lg font-semibold text-foreground">Community not found</h1>
        <Link to={isAuthenticated ? '/communities' : '/'} className="mt-4 inline-block text-sm text-primary hover:underline">
          {isAuthenticated ? 'Browse communities →' : 'Go to TapByWisein →'}
        </Link>
      </div>
    );
  }

  const { community: c, events, isMember, isOwner } = data;
  const orgName = [c.organizer?.profile?.firstName, c.organizer?.profile?.lastName].filter(Boolean).join(' ');

  const onFollow = () => {
    if (!isAuthenticated) {
      navigate('/login', { state: { from: { pathname: `/community/${slug}` } } });
      return;
    }
    if (isMember) {
      setConfirmLeave(true);
      return;
    }
    toggle.mutate({ id: c.id, join: true });
  };

  return wrap(
    <>
        <div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/communities'))}
            className="-ml-2 text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="w-4 h-4 mr-1.5" /> Back
          </Button>
        </div>

        {/* Community header */}
        <Surface elevated className="space-y-4">
          {/* Wraps on phones: the name keeps at least 10rem and the Follow
              button drops to a full-width row instead of squeezing it. */}
          <div className="flex flex-wrap items-start gap-4">
            {c.avatar ? (
              <img src={c.avatar} alt="" className="h-16 w-16 rounded-2xl object-cover shrink-0" />
            ) : (
              <div className="h-16 w-16 rounded-2xl bg-primary/10 flex items-center justify-center shrink-0">
                <Boxes className="w-7 h-7 text-primary" />
              </div>
            )}
            <div className="min-w-[10rem] flex-1">
              <h1 className="text-2xl font-bold text-foreground leading-tight break-words">{c.name}</h1>
              {c.category && <p className="text-xs text-muted-foreground mt-0.5">{c.category}</p>}
              {orgName && <p className="text-sm text-muted-foreground mt-1">by {orgName}</p>}
            </div>
            <div className="flex items-center gap-2 shrink-0 max-sm:w-full">
              <Button size="sm" variant={isMember ? 'outline' : 'default'} onClick={onFollow} disabled={toggle.isPending} className="max-sm:flex-1">
                {isMember ? <><Check className="w-3.5 h-3.5 mr-1.5" /> Following</> : <><Plus className="w-3.5 h-3.5 mr-1.5" /> Follow</>}
              </Button>
              {(isOwner || (userId && c.organizerId === userId)) && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setConfirmDelete(true)}
                  disabled={deleteMutation.isPending}
                  className="text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive"
                  aria-label="Delete community"
                >
                  <Trash2 className="w-3.5 h-3.5 mr-1" /> Delete
                </Button>
              )}
            </div>
          </div>
          {c.description && <p className="text-sm text-foreground leading-relaxed">{c.description}</p>}
          <div className="flex gap-5 text-sm text-muted-foreground pt-1">
            <span className="flex items-center gap-1.5"><Users className="w-4 h-4" /> {c.memberCount} members</span>
            <span className="flex items-center gap-1.5"><Calendar className="w-4 h-4" /> {c.eventCount} events</span>
          </div>
        </Surface>

        {/* Feed — posts, comments, organizer announcements. The feed scrolls
            inside itself like a chat, so it needs a height limit: without one
            it grows with every post, the composer ends up below all of them
            and the page never opens at the latest post. */}
        <div className="flex flex-col max-h-[70dvh] md:max-h-[640px]">
          <CommunityFeed communityId={c.id} isMember={isMember} isOwner={isOwner} />
        </div>

        {/* Events */}
        <div>
          <h2 className="text-sm font-semibold text-foreground mb-3">Events</h2>
          {events.length === 0 ? (
            <Surface className="text-center py-10">
              <Calendar className="w-8 h-8 text-muted-foreground/40 mx-auto mb-2" />
              <p className="text-sm text-muted-foreground">
                {isMember
                  ? "No events yet. You'll hear about the next one."
                  : 'No events yet. Follow to hear about the next one.'}
              </p>
            </Surface>
          ) : (
            <div className="space-y-3">
              {events.map((e) => {
                const upcoming = new Date(e.startDate) >= new Date();
                return (
                  <Link key={e.id} to={`/e/${e.id}`}>
                    <Surface hover className="flex items-center gap-4">
                      <div className="text-center w-12 shrink-0">
                        <p className="text-[10px] uppercase text-muted-foreground">
                          {new Date(e.startDate).toLocaleDateString('en-US', { month: 'short' })}
                        </p>
                        <p className="text-xl font-bold text-foreground leading-none">
                          {new Date(e.startDate).getDate()}
                        </p>
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3 className="font-semibold text-foreground truncate">{e.title}</h3>
                        <p className="text-xs text-muted-foreground flex items-center gap-1.5 mt-0.5">
                          {(e.city || e.locationType === 'VIRTUAL') && (
                            <><MapPin className="w-3 h-3" /> {e.locationType === 'VIRTUAL' ? 'Online' : e.city}</>
                          )}
                        </p>
                      </div>
                      <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${upcoming ? 'bg-emerald-500/15 text-emerald-700' : 'bg-muted text-muted-foreground'}`}>
                        {upcoming ? 'Upcoming' : 'Past'}
                      </span>
                    </Surface>
                  </Link>
                );
              })}
            </div>
          )}
        </div>

      <LeaveCommunityDialog
        communityName={confirmLeave ? c.name : null}
        onCancel={() => setConfirmLeave(false)}
        onConfirm={() => {
          toggle.mutate({ id: c.id, join: false });
          setConfirmLeave(false);
        }}
      />

      <DeleteCommunityDialog
        communityName={confirmDelete ? c.name : null}
        isDeleting={deleteMutation.isPending}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={async () => {
          try {
            await deleteMutation.mutateAsync(c.id);
            setConfirmDelete(false);
            navigate('/communities');
          } catch {
            // Error handled by mutation onError
          }
        }}
      />
    </>
  );
};

export default CommunityPublicPage;
