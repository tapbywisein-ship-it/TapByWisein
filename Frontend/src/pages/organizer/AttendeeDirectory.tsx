import { useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { OrganizerLayout } from '@/components/OrganizerLayout';
import { Surface } from '@/components/Surface';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Search, Filter, Download, Eye, Mail, Users, Star, Crown, AlertCircle,
  CheckSquare, Square, X, Send, Info,
} from 'lucide-react';
import { useOrgAttendees, useSendAttendeeBlast } from '@/hooks/useOrganizer';
import type { AttendeeItem } from '@/services/organizer.service';

const statusConfig: Record<string, { label: string; color: string }> = {
  REGISTERED: { label: 'Registered', color: 'bg-blue-500/10 text-blue-400 border-blue-500/20' },
  ATTENDED:   { label: 'Checked\u00A0In', color: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' },
  WAITLISTED: { label: 'Waitlisted', color: 'bg-amber-500/10 text-amber-400 border-amber-500/20' },
  CANCELLED:  { label: 'Cancelled',  color: 'bg-red-500/10 text-red-400 border-red-500/20' },
};

const PLACEHOLDER_BODY = `Hi {{firstName}},

We have an exciting update for you!

[Your message here]

Best,
[Your name]`;

const AttendeeAvatar = ({
  src,
  name,
  className = "w-8 h-8",
  textClassName = "text-xs",
}: {
  src?: string | null;
  name: string;
  className?: string;
  textClassName?: string;
}) => {
  const [error, setError] = useState(false);
  const initial = (name || '?')[0]?.toUpperCase();

  if (!src || error) {
    return (
      <div
        className={`${className} rounded-full bg-primary/20 text-primary flex items-center justify-center font-bold flex-shrink-0 border border-primary/30 select-none ${textClassName}`}
      >
        {initial}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={name}
      loading="lazy"
      onError={() => setError(true)}
      className={`${className} rounded-full object-cover flex-shrink-0 border border-primary/20`}
    />
  );
};

const AttendeeDirectoryPage = () => {
  const [search, setSearch]             = useState('');
  const [selectedAttendee, setSelectedAttendee] = useState<AttendeeItem | null>(null);

  // Bulk selection
  const [selected, setSelected] = useState<Set<string>>(new Set());

  // Email blast modal
  const [blastOpen, setBlastOpen] = useState(false);
  const [subject, setSubject]     = useState('');
  const [body, setBody]           = useState(PLACEHOLDER_BODY);
  const [previewMode, setPreviewMode] = useState(false);

  const { data, isLoading, isError } = useOrgAttendees({ search: search || undefined });
  const sendBlast = useSendAttendeeBlast();
  const attendees = data?.attendees ?? [];

  const checkedInCount = attendees.filter((a) => a.checkedIn).length;
  const founderCount   = attendees.filter((a) => a.user?.founderCard?.status === 'ACTIVE').length;
  const avgScore       = attendees.length
    ? Math.round(attendees.reduce((s, a) => s + (a.user?.gamification?.fkScore ?? 0), 0) / attendees.length)
    : 0;

  // Only attendees with a user id can be targeted
  const selectableIds = useMemo(() => attendees.map((a) => a.user?.id).filter(Boolean) as string[], [attendees]);

  const allSelected   = selectableIds.length > 0 && selectableIds.every((id) => selected.has(id));
  const someSelected  = selected.size > 0;

  const toggleOne = (userId: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });

  const toggleAll = () =>
    setSelected(allSelected ? new Set() : new Set(selectableIds));

  const clearSelection = () => setSelected(new Set());

  const handleExport = () => {
    const csv = ['Name,Company,Position,Event,Tier,FK Score,Email,Status']
      .concat(
        attendees.map((a) => {
          const name = a.user?.profile ? `${a.user.profile.firstName} ${a.user.profile.lastName}` : a.email;
          return `"${name}","${a.user?.profile?.company ?? ''}","${a.user?.profile?.position ?? ''}","${a.event?.title ?? ''}","${a.user?.founderCard?.status === 'ACTIVE' ? 'FounderCard' : 'Free'}",${a.user?.gamification?.fkScore ?? 0},"${a.email}",${a.status}`;
        })
      )
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url  = URL.createObjectURL(blob);
    const el   = document.createElement('a');
    el.href     = url;
    el.download = 'attendee-directory.csv';
    el.click();
    URL.revokeObjectURL(url);
  };

  const handleSendBlast = () => {
    if (!subject.trim() || !body.trim()) return;
    sendBlast.mutate(
      { userIds: Array.from(selected), subject: subject.trim(), body: body.trim() },
      {
        onSuccess: () => {
          setBlastOpen(false);
          setSubject('');
          setBody(PLACEHOLDER_BODY);
          clearSelection();
        },
      }
    );
  };

  // Preview: replace {{firstName}} with a sample name
  const previewBody = body.replace(/\{\{\s*firstName\s*\}\}/g, 'Alex');

  return (
    <OrganizerLayout>
      <div className="space-y-6 pb-8">
        {/* Header */}
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-semibold text-foreground">Attendee Directory</h1>
            <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">{attendees.length} attendees across all events</p>
          </div>
          <Button size="sm" onClick={handleExport} disabled={attendees.length === 0}>
            <Download className="w-4 h-4 mr-1.5" /> Export CSV
          </Button>
        </div>

        {isError && (
          <div className="flex items-center gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            Failed to load attendee directory. Try refreshing the page.
          </div>
        )}

        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-4">
          {[
            { label: 'Total Registered', value: attendees.length, icon: Users },
            { label: 'Checked In',       value: checkedInCount,   icon: Star  },
            { label: 'FounderCard',      value: founderCount,     icon: Crown },
            { label: 'Avg FK Score',     value: avgScore,         icon: Star  },
          ].map(({ label, value, icon: Icon }, i) => (
            <motion.div key={i} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.08 }}>
              <Surface className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-primary flex items-center justify-center flex-shrink-0">
                  <Icon className="w-4 h-4 text-primary-foreground" />
                </div>
                <div>
                  {isLoading ? (
                    <div className="h-5 w-10 bg-muted/50 rounded animate-pulse mb-1" />
                  ) : (
                    <p className="text-xl font-bold text-foreground">{value}</p>
                  )}
                  <p className="text-[11px] text-muted-foreground">{label}</p>
                </div>
              </Surface>
            </motion.div>
          ))}
        </div>

        {/* Search */}
        <Surface className="flex flex-wrap gap-3 items-center">
          <div className="relative flex-1 min-w-48">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full px-3 py-2 pl-10 text-base sm:text-sm bg-background border border-input rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
              placeholder="Search by name or company..."
            />
          </div>
          <div className="flex items-center gap-2">
            <Filter className="w-4 h-4 text-muted-foreground" />
            <span className="text-xs text-muted-foreground">{attendees.length} results</span>
          </div>
        </Surface>

        {/* Bulk action bar */}
        <AnimatePresence>
          {someSelected && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className="flex items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3"
            >
              <span className="text-sm font-medium text-foreground">
                {selected.size} attendee{selected.size !== 1 ? 's' : ''} selected
              </span>
              <div className="flex-1" />
              <Button
                size="sm"
                onClick={() => setBlastOpen(true)}
              >
                <Mail className="w-4 h-4 mr-1.5" />
                Send Email
              </Button>
              <Button size="sm" variant="ghost" onClick={clearSelection}>
                <X className="w-4 h-4" />
              </Button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Table */}
        <Surface padding="none" className="overflow-hidden">
          {isLoading ? (
            <div className="p-6 space-y-3">
              {[...Array(5)].map((_, i) => <div key={i} className="h-12 bg-muted/50 rounded-xl animate-pulse" />)}
            </div>
          ) : attendees.length === 0 ? (
            <div className="text-center py-12">
              <Users className="w-10 h-10 text-muted-foreground/40 mx-auto mb-3" />
              <p className="text-sm text-muted-foreground">
                {search ? 'No attendees match your search.' : 'No attendees yet. Create and publish an event to get registrations.'}
              </p>
            </div>
          ) : (
            <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full min-w-[850px] table-auto">
                <thead>
                  <tr className="border-b border-border">
                    <th className="px-4 py-3 w-10">
                      <button
                        onClick={toggleAll}
                        className="text-muted-foreground hover:text-foreground transition-colors"
                        title={allSelected ? 'Deselect all' : 'Select all'}
                      >
                        {allSelected
                          ? <CheckSquare className="w-4 h-4 text-primary" />
                          : <Square className="w-4 h-4" />
                        }
                      </button>
                    </th>
                    <th className="text-left text-xs text-muted-foreground font-medium px-4 py-3 whitespace-nowrap min-w-[180px]">Attendee</th>
                    <th className="text-left text-xs text-muted-foreground font-medium px-4 py-3 whitespace-nowrap min-w-[120px]">Company</th>
                    <th className="text-left text-xs text-muted-foreground font-medium px-4 py-3 whitespace-nowrap min-w-[140px]">Event</th>
                    <th className="text-left text-xs text-muted-foreground font-medium px-4 py-3 whitespace-nowrap min-w-[100px]">Tier</th>
                    <th className="text-left text-xs text-muted-foreground font-medium px-4 py-3 whitespace-nowrap min-w-[80px]">FK Score</th>
                    <th className="text-left text-xs text-muted-foreground font-medium px-4 py-3 whitespace-nowrap w-32 min-w-[128px]">Status</th>
                    <th className="text-right text-xs text-muted-foreground font-medium px-4 py-3 whitespace-nowrap w-20"></th>
                  </tr>
                </thead>
                <tbody>
                  <AnimatePresence>
                    {attendees.map((a, i) => {
                      const name = a.user?.profile
                        ? `${a.user.profile.firstName} ${a.user.profile.lastName}`.trim()
                        : a.email;
                      const isFounder = a.user?.founderCard?.status === 'ACTIVE';
                      const sc = statusConfig[a.status] ?? statusConfig['REGISTERED'];
                      const userId = a.user?.id;
                      const isSelected = userId ? selected.has(userId) : false;

                      return (
                        <motion.tr
                          key={a.id}
                          initial={{ opacity: 0, x: -10 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0 }}
                          transition={{ delay: i * 0.03 }}
                          className={`border-b border-border/50 transition-colors ${isSelected ? 'bg-primary/5' : 'hover:bg-muted/20'}`}
                        >
                          <td className="px-4 py-3 w-10">
                            {userId ? (
                              <button
                                onClick={() => toggleOne(userId)}
                                className="text-muted-foreground hover:text-foreground transition-colors"
                              >
                                {isSelected
                                  ? <CheckSquare className="w-4 h-4 text-primary" />
                                  : <Square className="w-4 h-4" />
                                }
                              </button>
                            ) : null}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              <AttendeeAvatar src={a.user?.profile?.avatar} name={name} className="w-8 h-8" textClassName="text-xs" />
                              <div>
                                <p className="text-sm font-medium text-foreground whitespace-nowrap">{name}</p>
                                <p className="text-[11px] text-muted-foreground">{a.user?.profile?.position ?? a.email}</p>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">
                            {a.user?.profile?.company ?? '-'}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span className="chip text-[10px] whitespace-nowrap">{a.event?.title ?? '-'}</span>
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            {isFounder ? (
                              <span className="flex items-center gap-1 text-[10px] text-primary whitespace-nowrap"><Crown className="w-3 h-3" /> FounderCard</span>
                            ) : (
                              <span className="text-[10px] text-muted-foreground whitespace-nowrap">Free</span>
                            )}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span className="text-sm font-bold text-foreground">
                              {a.user?.gamification?.fkScore ?? 0}
                            </span>
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap w-32 min-w-[128px]">
                            <span className={`inline-flex items-center justify-center px-2.5 py-0.5 rounded-full text-[10px] font-medium border whitespace-nowrap shrink-0 select-none ${sc.color}`}>
                              {sc.label}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setSelectedAttendee(a)}>
                              <Eye className="w-3 h-3 mr-1" /> View
                            </Button>
                          </td>
                        </motion.tr>
                      );
                    })}
                  </AnimatePresence>
                </tbody>
              </table>
            </div>

            {/* Mobile: stacked cards — no horizontal scroll, everything readable vertically */}
            <div className="md:hidden divide-y divide-border/50">
              {attendees.map((a) => {
                const name = a.user?.profile
                  ? `${a.user.profile.firstName} ${a.user.profile.lastName}`.trim()
                  : a.email;
                const isFounder = a.user?.founderCard?.status === 'ACTIVE';
                const sc = statusConfig[a.status] ?? statusConfig['REGISTERED'];
                const userId = a.user?.id;
                const isSelected = userId ? selected.has(userId) : false;
                const roleLine =
                  [a.user?.profile?.position, a.user?.profile?.company]
                    .map((v) => v?.trim())
                    .filter(Boolean)
                    .join(' · ') || a.email;

                return (
                  <div key={a.id} className={`px-3.5 py-3.5 ${isSelected ? 'bg-primary/5' : ''}`}>
                    <div className="flex items-start gap-2.5">
                      {userId && (
                        <button
                          onClick={() => toggleOne(userId)}
                          className="mt-2 text-muted-foreground hover:text-foreground transition-colors flex-shrink-0"
                          aria-label={isSelected ? `Deselect ${name}` : `Select ${name}`}
                        >
                          {isSelected
                            ? <CheckSquare className="w-4 h-4 text-primary" />
                            : <Square className="w-4 h-4" />}
                        </button>
                      )}
                      <AttendeeAvatar src={a.user?.profile?.avatar} name={name} className="w-9 h-9 mt-0.5" textClassName="text-xs" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-sm font-semibold text-foreground truncate">{name}</p>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium border flex-shrink-0 ${sc.color}`}>
                            {sc.label}
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground truncate mt-0.5">
                          {roleLine}
                        </p>
                        <div className="mt-2.5 flex items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 min-w-0">
                            <span className="chip text-[10px] max-w-[140px] truncate">{a.event?.title ?? '-'}</span>
                            {isFounder ? (
                              <span className="flex items-center gap-1 text-[11px] font-medium text-primary whitespace-nowrap"><Crown className="w-3 h-3" /> FounderCard</span>
                            ) : (
                              <span className="text-[11px] text-muted-foreground whitespace-nowrap">Free</span>
                            )}
                            <span className="text-muted-foreground/40 text-[10px]" aria-hidden>·</span>
                            <span className="text-[11px] text-muted-foreground whitespace-nowrap">FK <span className="font-bold text-foreground">{a.user?.gamification?.fkScore ?? 0}</span></span>
                          </div>
                          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs shrink-0 text-primary hover:text-primary" onClick={() => setSelectedAttendee(a)}>
                            <Eye className="w-3.5 h-3.5 mr-1" /> View
                          </Button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            </>
          )}
        </Surface>
      </div>

      {/* Attendee Detail Modal */}
      <AnimatePresence>
        {selectedAttendee && (() => {
          const a = selectedAttendee;
          const name = a.user?.profile
            ? `${a.user.profile.firstName} ${a.user.profile.lastName}`.trim()
            : a.email;
          const sc = statusConfig[a.status] ?? statusConfig['REGISTERED'];
          return (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4"
              onClick={(e) => e.target === e.currentTarget && setSelectedAttendee(null)}
            >
              <motion.div initial={{ scale: 0.9, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9, y: 20 }} className="w-full max-w-sm">
                <Surface className="relative">
                  <button onClick={() => setSelectedAttendee(null)} className="absolute top-4 right-4 text-muted-foreground hover:text-foreground text-xs">✕</button>
                  <div className="text-center mb-5">
                    <div className="flex justify-center mb-3">
                      <AttendeeAvatar src={a.user?.profile?.avatar} name={name} className="w-16 h-16" textClassName="text-xl" />
                    </div>
                    <h3 className="text-xl font-semibold text-foreground">{name}</h3>
                    <p className="text-sm text-muted-foreground">
                      {[a.user?.profile?.position, a.user?.profile?.company].map((v) => v?.trim()).filter(Boolean).join(' · ')}
                    </p>
                    <div className="flex justify-center gap-2 mt-2">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${sc.color}`}>{sc.label}</span>
                      {a.user?.founderCard?.status === 'ACTIVE' && (
                        <span className="flex items-center gap-1 text-[10px] text-primary chip"><Crown className="w-3 h-3" /> FounderCard</span>
                      )}
                    </div>
                  </div>
                  <div className="space-y-2 text-sm">
                    {[
                      { label: 'Email',      value: a.email },
                      { label: 'Event',      value: a.event?.title ?? '-' },
                      { label: 'FK Score',   value: a.user?.gamification?.fkScore ?? 0 },
                      { label: 'Registered', value: new Date(a.registeredAt).toLocaleDateString() },
                    ].map(({ label, value }) => (
                      <div key={label} className="flex items-center justify-between py-2 border-b border-border/50">
                        <span className="text-muted-foreground">{label}</span>
                        <span className="text-foreground font-medium text-xs">{value}</span>
                      </div>
                    ))}
                  </div>
                  <div className="flex gap-2 mt-4">
                    <Button asChild variant="ghost" size="sm" className="text-xs">
                      <a
                        href={`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(a.email)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <Mail className="w-3 h-3 mr-1" /> Email
                      </a>
                    </Button>
                  </div>
                </Surface>
              </motion.div>
            </motion.div>
          );
        })()}
      </AnimatePresence>

      {/* Bulk Email Modal */}
      <AnimatePresence>
        {blastOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-end sm:items-center justify-center p-4"
            onClick={(e) => e.target === e.currentTarget && setBlastOpen(false)}
          >
            <motion.div
              initial={{ scale: 0.95, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, y: 20 }}
              className="w-full max-w-lg"
            >
              <Surface className="relative space-y-4">
                {/* Modal header */}
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center">
                      <Mail className="w-4 h-4 text-primary" />
                    </div>
                    <div>
                      <p className="font-semibold text-foreground text-sm">Send Email</p>
                      <p className="text-[11px] text-muted-foreground">To {selected.size} attendee{selected.size !== 1 ? 's' : ''}</p>
                    </div>
                  </div>
                  <button onClick={() => setBlastOpen(false)} className="text-muted-foreground hover:text-foreground">
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Tip */}
                <div className="flex items-start gap-2 rounded-lg bg-muted/50 px-3 py-2.5 text-xs text-muted-foreground">
                  <Info className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
                  Use <code className="mx-1 font-mono bg-background px-1 rounded">{`{{firstName}}`}</code> to personalize each email with the attendee's first name.
                </div>

                {/* Toggle preview */}
                <div className="flex gap-2 border-b border-border pb-1">
                  {['Write', 'Preview'].map((tab) => (
                    <button
                      key={tab}
                      onClick={() => setPreviewMode(tab === 'Preview')}
                      className={`text-xs font-medium pb-1.5 border-b-2 transition-colors ${
                        (tab === 'Preview') === previewMode
                          ? 'border-primary text-primary'
                          : 'border-transparent text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {tab}
                    </button>
                  ))}
                </div>

                {!previewMode ? (
                  <div className="space-y-3">
                    <div className="space-y-1">
                      <Label htmlFor="blast-subject">Subject *</Label>
                      <Input
                        id="blast-subject"
                        value={subject}
                        onChange={(e) => setSubject(e.target.value)}
                        placeholder="e.g. Exciting update from [Your Event]"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="blast-body">Message *</Label>
                      <Textarea
                        id="blast-body"
                        value={body}
                        onChange={(e) => setBody(e.target.value)}
                        rows={8}
                        className="resize-none font-mono text-xs"
                        placeholder="Write your message…"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="rounded-lg border border-border bg-muted/20 p-3">
                      <p className="text-xs text-muted-foreground mb-1">Subject</p>
                      <p className="text-sm font-medium text-foreground">{subject || <span className="italic text-muted-foreground">No subject</span>}</p>
                    </div>
                    <div className="rounded-lg border border-border bg-muted/20 p-3 min-h-32">
                      <p className="text-xs text-muted-foreground mb-1">Body (sample for "Alex")</p>
                      <p className="text-sm text-foreground whitespace-pre-wrap">{previewBody}</p>
                    </div>
                  </div>
                )}

                <div className="flex gap-2 pt-1">
                  <Button variant="outline" className="flex-1" onClick={() => setBlastOpen(false)} disabled={sendBlast.isPending}>
                    Cancel
                  </Button>
                  <Button
                    className="flex-1"
                    onClick={handleSendBlast}
                    disabled={!subject.trim() || !body.trim() || sendBlast.isPending}
                  >
                    <Send className="w-4 h-4 mr-1.5" />
                    {sendBlast.isPending ? 'Sending…' : `Send to ${selected.size}`}
                  </Button>
                </div>
              </Surface>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </OrganizerLayout>
  );
};

export default AttendeeDirectoryPage;
