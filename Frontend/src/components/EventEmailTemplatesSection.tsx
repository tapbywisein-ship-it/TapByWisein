import { useState } from 'react';
import { Check, ChevronDown, ChevronUp, Loader2, Mail, RotateCcw, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  EVENT_EMAIL_TEMPLATE_KEYS,
  organizerService,
  type EmailTemplateTone,
  type EventEmailTemplateKey,
  type EventEmailTemplatesMap,
} from '@/services/organizer.service';

interface TemplateMeta {
  key: EventEmailTemplateKey;
  label: string;
  shortLabel: string;
  description: string;
}

export const EVENT_EMAIL_TEMPLATE_META: TemplateMeta[] = [
  {
    key: 'registrationSuccessful',
    label: 'Registration Successful',
    shortLabel: 'Registered',
    description: 'Confirmation that the registration has been received.',
  },
  {
    key: 'registrationApproved',
    label: 'Registration Approved',
    shortLabel: 'Approved',
    description: 'Notification that the host has approved the attendee.',
  },
  {
    key: 'registrationRejected',
    label: 'Registration Rejected',
    shortLabel: 'Rejected',
    description: 'Notification informing the attendee that their registration was declined.',
  },
  {
    key: 'reminder3Days',
    label: '3 Days Before Event',
    shortLabel: '3 Days Before',
    description: 'Reminder email sent 3 days prior to start time.',
  },
  {
    key: 'reminder1Day',
    label: '1 Day Before Event',
    shortLabel: '1 Day Before',
    description: 'Reminder email sent 24 hours before the event.',
  },
  {
    key: 'reminder12Hours',
    label: '12 Hours Before Event',
    shortLabel: '12 Hours Before',
    description: 'Final countdown reminder email before check-in.',
  },
  {
    key: 'eventDayCheck',
    label: 'Event-Day Attendance Check',
    shortLabel: 'Day-of Check',
    description:
      'Asks attendees on event day to confirm attendance. If they decline, the host is notified and the spot opens.',
  },
];

const PLACEHOLDERS = [
  '{{attendeeName}}',
  '{{eventTitle}}',
  '{{eventDate}}',
  '{{eventLocation}}',
  '{{organizerName}}',
] as const;

interface Props {
  value: EventEmailTemplatesMap;
  onChange: (next: EventEmailTemplatesMap) => void;
  eventContext: {
    title: string;
    description: string;
    startDate?: string;
    endDate?: string;
    timezone?: string;
    location?: string;
    organizerName?: string;
    organizerCompany?: string;
    requiresApproval?: boolean;
  };
  isDark: boolean;
}

export function EventEmailTemplatesSection({ value, onChange, eventContext, isDark }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [activeKey, setActiveKey] = useState<EventEmailTemplateKey>('registrationSuccessful');
  const [tone, setTone] = useState<EmailTemplateTone>('friendly');
  const [generatingAll, setGeneratingAll] = useState(false);

  const masterEnabled = value.enabled !== false;

  const generatedCount = EVENT_EMAIL_TEMPLATE_KEYS.filter((k) => {
    const item = value[k];
    return !!item?.subject?.trim() && !!item?.body?.trim();
  }).length;

  const activeMeta =
    EVENT_EMAIL_TEMPLATE_META.find((m) => m.key === activeKey) ?? EVENT_EMAIL_TEMPLATE_META[0];
  const activeTemplate = value[activeKey];

  const toggleMasterEnabled = () => {
    const nextEnabled = !masterEnabled;
    if (!nextEnabled) setExpanded(false);
    onChange({
      ...value,
      enabled: nextEnabled,
    });
  };

  const handleGenerate = async () => {
    if (!masterEnabled) return;
    if (!eventContext.title.trim()) {
      toast.error('Add an event name first so AI can tailor the email templates.');
      return;
    }

    setGeneratingAll(true);

    try {
      const res = await organizerService.generateEmailTemplates({
        title: eventContext.title.trim(),
        description: eventContext.description.trim() || undefined,
        startDate: eventContext.startDate,
        endDate: eventContext.endDate,
        timezone: eventContext.timezone,
        location: eventContext.location?.trim() || undefined,
        organizerName: eventContext.organizerName?.trim() || undefined,
        organizerCompany: eventContext.organizerCompany?.trim() || undefined,
        requiresApproval: eventContext.requiresApproval,
        tone,
      });

      const merged: EventEmailTemplatesMap = { ...value, enabled: true };
      for (const key of EVENT_EMAIL_TEMPLATE_KEYS) {
        const tpl = res.data.templates[key];
        if (!tpl) continue;
        merged[key] = {
          ...tpl,
          enabled: value[key]?.enabled ?? tpl.enabled ?? true,
        };
      }
      onChange(merged);
      setExpanded(true);
      toast.success(`Generated all 7 templates (${tone} tone)`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to generate email templates');
    } finally {
      setGeneratingAll(false);
    }
  };

  const updateCurrentField = (patch: Partial<{ subject: string; body: string; enabled: boolean }>) => {
    const current = value[activeKey] ?? { subject: '', body: '', enabled: true };
    onChange({
      ...value,
      [activeKey]: {
        ...current,
        ...patch,
      },
    });
  };

  const insertPlaceholder = (token: string) => {
    const currentBody = activeTemplate?.body ?? '';
    const spacer = currentBody && !currentBody.endsWith(' ') && !currentBody.endsWith('\n') ? ' ' : '';
    updateCurrentField({ body: `${currentBody}${spacer}${token}` });
  };

  return (
    <div className="space-y-2.5 pt-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p
          className={`text-xs font-semibold uppercase tracking-wider flex items-center gap-1.5 ${
            isDark ? 'text-neutral-400' : 'text-neutral-500'
          }`}
        >
          <Mail className="w-3.5 h-3.5 text-primary shrink-0" />
          <span>Automated Email Templates</span>
        </p>
        <div className="flex items-center gap-3">
          {masterEnabled && (
            generatedCount > 0 ? (
              <button
                type="button"
                disabled
                title="Coming soon"
                onClick={() => {}}
                className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground opacity-55 cursor-not-allowed"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Regenerate all with AI
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleGenerate()}
                disabled={generatingAll}
                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline disabled:opacity-60"
              >
                {generatingAll ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                Generate with AI
              </button>
            )
          )}
          <button
            type="button"
            role="switch"
            aria-checked={masterEnabled}
            aria-label="Toggle automated email templates"
            onClick={toggleMasterEnabled}
            className="inline-flex items-center gap-1.5 text-xs font-medium focus:outline-none"
          >
            <span className={isDark ? 'text-neutral-400' : 'text-neutral-600'}>
              {masterEnabled ? 'On' : 'Off'}
            </span>
            <span
              className={`w-9 h-5 rounded-full relative transition-colors flex-shrink-0 ${
                masterEnabled
                  ? 'bg-primary'
                  : isDark
                    ? 'bg-black/40 border border-white/20'
                    : 'bg-neutral-200 border border-neutral-300'
              }`}
            >
              <span
                className={`absolute top-0.5 w-4 h-4 rounded-full transition-all bg-white shadow-sm ${
                  masterEnabled ? 'right-0.5' : 'left-0.5'
                }`}
              />
            </span>
          </button>
        </div>
      </div>

      <div className={`p-4 rounded-[14px] premium-glass-card space-y-3 transition-opacity ${masterEnabled ? '' : 'opacity-75'}`}>
        {!masterEnabled ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <p className={`text-xs font-medium ${isDark ? 'text-neutral-200' : 'text-neutral-800'}`}>
                Automated attendee emails are turned off
              </p>
              <p className={`text-[11px] ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                Registration, reminder, and day-of check emails won't be sent automatically unless you turn this back on.
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={toggleMasterEnabled}
              className="h-8 px-3 text-xs shrink-0 self-start sm:self-auto"
            >
              Turn On
            </Button>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <p className={`text-xs font-medium ${isDark ? 'text-neutral-200' : 'text-neutral-800'}`}>
                {generatedCount > 0
                  ? `${generatedCount} of 7 email templates configured`
                  : 'Let AI write all 7 attendee notification emails'}
              </p>
              <p className={`text-[11px] ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                Covers registration, approval/rejection, 3d / 1d / 12h reminders, and event-day attendance checks.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {generatedCount === 0 ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => handleGenerate()}
                  disabled={generatingAll}
                  className="h-8 px-3 text-xs gap-1.5"
                >
                  {generatingAll ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  Generate with AI
                </Button>
              ) : null}
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setExpanded((e) => !e)}
                className="h-8 px-2.5 text-xs gap-1"
              >
                {expanded ? 'Hide' : 'Customize'}
                {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </Button>
            </div>
          </div>
        )}

        {masterEnabled && expanded && (
          <div className="pt-2 border-t border-border/60 space-y-3">
            {/* Tone & Generate toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className={`text-[11px] font-medium ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                  Tone:
                </span>
                {(['friendly', 'professional', 'energetic'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTone(t)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium capitalize transition-colors ${
                      tone === t
                        ? 'bg-primary text-white'
                        : isDark
                          ? 'bg-white/5 text-neutral-300 hover:bg-white/10'
                          : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200/70'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={generatingAll}
                onClick={() => handleGenerate()}
                className="h-7 px-2.5 text-[11px] gap-1"
              >
                {generatingAll ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Sparkles className="w-3 h-3 text-primary" />
                )}
                Generate all 7
              </Button>
            </div>

            {/* 7 notification pills */}
            <div className="flex flex-wrap gap-1.5">
              {EVENT_EMAIL_TEMPLATE_META.map((item) => {
                const tpl = value[item.key];
                const isReady = !!tpl?.subject?.trim() && !!tpl?.body?.trim();
                const isDisabled = tpl?.enabled === false;
                const active = activeKey === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setActiveKey(item.key)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition-all ${
                      active
                        ? 'border-primary bg-primary/10 text-primary'
                        : isDark
                          ? 'border-white/10 bg-black/20 text-neutral-300 hover:border-white/25'
                          : 'border-neutral-200 bg-white/80 text-neutral-700 hover:border-neutral-300'
                    } ${isDisabled ? 'opacity-55 line-through' : ''}`}
                  >
                    {isReady && !isDisabled ? (
                      <Check className="w-3 h-3 text-emerald-500 shrink-0" />
                    ) : null}
                    <span>{item.shortLabel}</span>
                  </button>
                );
              })}
            </div>

            {/* Active template editor */}
            <div
              className={`rounded-xl p-3 space-y-2.5 border ${
                isDark ? 'border-white/10 bg-black/20' : 'border-neutral-200/80 bg-neutral-50/80'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className={`text-xs font-semibold ${isDark ? 'text-white' : 'text-neutral-900'}`}>
                    {activeMeta.label}
                  </p>
                  <p className={`text-[11px] ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                    {activeMeta.description}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <label className="flex items-center gap-1.5 text-[11px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={activeTemplate?.enabled !== false}
                      onChange={(e) => updateCurrentField({ enabled: e.target.checked })}
                      className="rounded border-border accent-primary"
                    />
                    <span className={isDark ? 'text-neutral-300' : 'text-neutral-700'}>Enabled</span>
                  </label>
                  <button
                    type="button"
                    disabled
                    title="Coming soon"
                    onClick={() => {}}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground opacity-55 cursor-not-allowed"
                  >
                    <RotateCcw className="w-3 h-3" />
                    AI rewrite
                  </button>
                </div>
              </div>

              {activeKey === 'eventDayCheck' && (
                <div className="rounded-lg bg-primary/10 border border-primary/20 px-2.5 py-1.5 text-[11px] text-primary">
                  This email automatically appends <strong>"Yes, I'm Attending"</strong> and{' '}
                  <strong>"No, Can't Make It"</strong> buttons. If an attendee declines, the host is notified and the spot opens up.
                </div>
              )}

              <div>
                <label
                  htmlFor={`email-subject-${activeKey}`}
                  className={`block text-[11px] font-medium mb-1 ${
                    isDark ? 'text-neutral-300' : 'text-neutral-700'
                  }`}
                >
                  Subject
                </label>
                <input
                  id={`email-subject-${activeKey}`}
                  value={activeTemplate?.subject ?? ''}
                  onChange={(e) => updateCurrentField({ subject: e.target.value })}
                  placeholder="Click Generate with AI or enter a subject line..."
                  className={`w-full h-9 px-3 rounded-lg text-base sm:text-xs font-medium focus:outline-none focus:ring-1 focus:ring-primary ${
                    isDark
                      ? 'bg-black/30 border border-white/10 text-white placeholder:text-neutral-500'
                      : 'bg-white border border-neutral-200 text-neutral-900 placeholder:text-neutral-400'
                  }`}
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor={`email-body-${activeKey}`}
                    className={`block text-[11px] font-medium ${
                      isDark ? 'text-neutral-300' : 'text-neutral-700'
                    }`}
                  >
                    Email Message
                  </label>
                  <span className={`text-[10px] ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                    Tap variable to insert
                  </span>
                </div>
                <textarea
                  id={`email-body-${activeKey}`}
                  rows={5}
                  value={activeTemplate?.body ?? ''}
                  onChange={(e) => updateCurrentField({ body: e.target.value })}
                  placeholder="Click Generate with AI or write your notification email..."
                  className={`w-full px-3 py-2 rounded-lg text-base sm:text-xs font-normal focus:outline-none focus:ring-1 focus:ring-primary resize-y ${
                    isDark
                      ? 'bg-black/30 border border-white/10 text-white placeholder:text-neutral-500'
                      : 'bg-white border border-neutral-200 text-neutral-900 placeholder:text-neutral-400'
                  }`}
                />
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {PLACEHOLDERS.map((token) => (
                    <button
                      key={token}
                      type="button"
                      onClick={() => insertPlaceholder(token)}
                      className={`px-2 py-0.5 rounded text-[10px] font-mono border transition-colors ${
                        isDark
                          ? 'border-white/10 bg-white/5 text-neutral-300 hover:bg-white/10'
                          : 'border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-100'
                      }`}
                    >
                      {token}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
