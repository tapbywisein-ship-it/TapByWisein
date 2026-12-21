import { env } from '@config/env';
import logger from '@utils/logger';

export const EVENT_EMAIL_TEMPLATE_KEYS = [
  'registrationSuccessful',
  'registrationApproved',
  'registrationRejected',
  'reminder3Days',
  'reminder1Day',
  'reminder12Hours',
  'eventDayCheck',
] as const;

export type EventEmailTemplateKey = (typeof EVENT_EMAIL_TEMPLATE_KEYS)[number];

export interface EventEmailTemplateItem {
  subject: string;
  body: string;
  enabled?: boolean;
}

export type EventEmailTemplatesMap = Partial<Record<EventEmailTemplateKey, EventEmailTemplateItem>>;

export type EmailTemplateTone = 'friendly' | 'professional' | 'energetic';

export interface GenerateEventEmailTemplatesInput {
  title: string;
  description?: string;
  startDate?: string;
  endDate?: string;
  timezone?: string;
  location?: string;
  organizerName?: string;
  organizerCompany?: string;
  requiresApproval?: boolean;
  tone?: EmailTemplateTone;
  templateKey?: EventEmailTemplateKey;
  variant?: number;
}

const KEY_DESCRIPTIONS: Record<EventEmailTemplateKey, string> = {
  registrationSuccessful: 'Confirmation that the attendee registration has been received',
  registrationApproved: 'Notification that the host has approved the attendee',
  registrationRejected: 'Notification informing the attendee that their registration was declined',
  reminder3Days: 'Reminder email sent 3 days before the event',
  reminder1Day: 'Reminder email sent 1 day before the event',
  reminder12Hours: 'Final reminder email sent 12 hours before the event',
  eventDayCheck:
    'Event-day attendance check asking registered attendees to confirm whether they are attending or not attending',
};

function sanitizeDescriptionSnippet(description?: string): string {
  if (!description) return '';
  const cleaned = description
    .replace(/[#*_`>-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  return cleaned.length > 180 ? `${cleaned.slice(0, 177).trimEnd()}...` : cleaned;
}

function buildFallbackTemplates(
  input: GenerateEventEmailTemplatesInput
): Record<EventEmailTemplateKey, EventEmailTemplateItem> {
  const tone: EmailTemplateTone = input.tone ?? 'friendly';
  const title = input.title.trim() || '{{eventTitle}}';
  const snippet = sanitizeDescriptionSnippet(input.description);
  const locationLine = input.location?.trim() || '{{eventLocation}}';
  const hostDisplay =
    [input.organizerName?.trim(), input.organizerCompany?.trim()].filter(Boolean).join(' · ') ||
    '{{organizerName}}';

  const summaryBlock = snippet ? `\n\nAbout ${title}: ${snippet}` : '';
  const summarySectionFormal = snippet ? `\n\nEvent overview: ${snippet}` : '';

  const approvalLineByTone: Record<EmailTemplateTone, string> = {
    friendly: input.requiresApproval
      ? 'The host is reviewing registrations now — you will get another email as soon as your spot is approved.'
      : 'Your registration is confirmed and we cannot wait to welcome you!',
    professional: input.requiresApproval
      ? 'Your registration is currently under review by the organizer. You will receive an update once an approval decision is made.'
      : 'Your registration has been confirmed and your seat is reserved.',
    energetic: input.requiresApproval
      ? 'Your request is in! The host is reviewing spots now and will notify you as soon as you are approved.'
      : "You're officially on the list — your spot is locked in!",
  };

  const byTone: Record<EmailTemplateTone, Record<EventEmailTemplateKey, EventEmailTemplateItem>> = {
    friendly: {
      registrationSuccessful: {
        subject: `We got your registration for {{eventTitle}}`,
        body: `Hi {{attendeeName}},\n\nThanks for registering for {{eventTitle}}! This is a quick confirmation that we've received your registration.\n\n${approvalLineByTone.friendly}\n\nDate: {{eventDate}}\nLocation: ${locationLine}${summaryBlock}\n\nWarmly,\n${hostDisplay}`,
        enabled: true,
      },
      registrationApproved: {
        subject: `Great news — you're approved for {{eventTitle}}!`,
        body: `Hi {{attendeeName}},\n\nAwesome news — the host has approved your registration for {{eventTitle}}! Your spot is officially confirmed.\n\nDate: {{eventDate}}\nLocation: ${locationLine}\n\nYour QR ticket is included below — just keep it handy for quick check-in when you arrive.\n\nLooking forward to seeing you,\n${hostDisplay}`,
        enabled: true,
      },
      registrationRejected: {
        subject: `Update on your registration for {{eventTitle}}`,
        body: `Hi {{attendeeName}},\n\nThank you for applying to join {{eventTitle}} on {{eventDate}}.\n\nUnfortunately, due to limited seats and event curation, we aren't able to approve your registration for this session. We truly appreciate your interest and hope to welcome you to a future event.\n\nWishing you all the best,\n${hostDisplay}`,
        enabled: true,
      },
      reminder3Days: {
        subject: `3 days to go: {{eventTitle}}`,
        body: `Hi {{attendeeName}},\n\nJust 3 days until {{eventTitle}}! Here are the details to help you plan ahead:\n\nDate: {{eventDate}}\nLocation: ${locationLine}${summaryBlock}\n\nIf your plans change, please cancel your registration from the event page so someone on the waitlist can take your spot.\n\nSee you soon,\n${hostDisplay}`,
        enabled: true,
      },
      reminder1Day: {
        subject: `Reminder: {{eventTitle}} is tomorrow!`,
        body: `Hi {{attendeeName}},\n\nFriendly reminder that {{eventTitle}} is happening tomorrow!\n\nDate: {{eventDate}}\nLocation: ${locationLine}\n\nPlease arrive a few minutes early and have your QR ticket ready for smooth check-in.\n\nLooking forward to seeing you,\n${hostDisplay}`,
        enabled: true,
      },
      reminder12Hours: {
        subject: `Final reminder: {{eventTitle}} starts in 12 hours`,
        body: `Hi {{attendeeName}},\n\nWe're just 12 hours away from {{eventTitle}}!\n\nDate: {{eventDate}}\nLocation: ${locationLine}\n\nHave your QR ticket ready at check-in. Safe travels, and see you shortly!\n\nWarmly,\n${hostDisplay}`,
        enabled: true,
      },
      eventDayCheck: {
        subject: `Today's the day — are you attending {{eventTitle}}?`,
        body: `Hi {{attendeeName}},\n\n{{eventTitle}} is happening today at ${locationLine} ({{eventDate}}).\n\nPlease click one of the buttons below to confirm whether you will attend. If you can no longer make it, letting us know right away notifies the host and opens your spot for another guest.\n\nThanks so much,\n${hostDisplay}`,
        enabled: true,
      },
    },
    professional: {
      registrationSuccessful: {
        subject: `Registration Confirmation: {{eventTitle}}`,
        body: `Dear {{attendeeName}},\n\nThank you for registering for {{eventTitle}}. This message confirms that your registration has been received.\n\n${approvalLineByTone.professional}\n\nDate & Time: {{eventDate}}\nLocation: ${locationLine}${summarySectionFormal}\n\nBest regards,\n${hostDisplay}`,
        enabled: true,
      },
      registrationApproved: {
        subject: `Registration Approved: {{eventTitle}}`,
        body: `Dear {{attendeeName}},\n\nWe are pleased to inform you that your registration for {{eventTitle}} has been approved by the organizer.\n\nDate & Time: {{eventDate}}\nLocation: ${locationLine}\n\nPlease present the attached QR pass at the check-in desk upon arrival.\n\nWarm regards,\n${hostDisplay}`,
        enabled: true,
      },
      registrationRejected: {
        subject: `Registration Status Update: {{eventTitle}}`,
        body: `Dear {{attendeeName}},\n\nThank you for your interest in attending {{eventTitle}} scheduled for {{eventDate}}.\n\nDue to capacity constraints and selection criteria, we are unable to confirm a seat for you at this event. Thank you for your understanding, and we hope to welcome you to future gatherings.\n\nSincerely,\n${hostDisplay}`,
        enabled: true,
      },
      reminder3Days: {
        subject: `3-Day Event Reminder: {{eventTitle}}`,
        body: `Dear {{attendeeName}},\n\nThis is a reminder that {{eventTitle}} will take place in three days.\n\nDate & Time: {{eventDate}}\nLocation: ${locationLine}${summarySectionFormal}\n\nShould your availability change, kindly cancel your registration on the event page so your seat may be allocated to another attendee.\n\nBest regards,\n${hostDisplay}`,
        enabled: true,
      },
      reminder1Day: {
        subject: `Upcoming Event Tomorrow: {{eventTitle}}`,
        body: `Dear {{attendeeName}},\n\nWe look forward to welcoming you tomorrow at {{eventTitle}}.\n\nDate & Time: {{eventDate}}\nLocation: ${locationLine}\n\nPlease plan to arrive 10–15 minutes prior to the scheduled start time with your QR pass accessible.\n\nWarm regards,\n${hostDisplay}`,
        enabled: true,
      },
      reminder12Hours: {
        subject: `Final Reminder: {{eventTitle}} Begins in 12 Hours`,
        body: `Dear {{attendeeName}},\n\n{{eventTitle}} is scheduled to begin in 12 hours.\n\nDate & Time: {{eventDate}}\nLocation: ${locationLine}\n\nKindly keep your QR ticket ready for check-in upon arrival.\n\nBest regards,\n${hostDisplay}`,
        enabled: true,
      },
      eventDayCheck: {
        subject: `Attendance Confirmation Required Today: {{eventTitle}}`,
        body: `Dear {{attendeeName}},\n\n{{eventTitle}} is taking place today at ${locationLine} ({{eventDate}}).\n\nPlease confirm your attendance using the options below. If you are unable to attend, selecting "No, Can't Make It" will promptly notify the host and release your seat to another guest.\n\nBest regards,\n${hostDisplay}`,
        enabled: true,
      },
    },
    energetic: {
      registrationSuccessful: {
        subject: `Boom! Registration received for {{eventTitle}}`,
        body: `Hey {{attendeeName}}!\n\nThanks for signing up for {{eventTitle}} — we've got your registration!\n\n${approvalLineByTone.energetic}\n\nWhen: {{eventDate}}\nWhere: ${locationLine}${summaryBlock}\n\nTalk soon,\n${hostDisplay}`,
        enabled: true,
      },
      registrationApproved: {
        subject: `You're in!! Welcome to {{eventTitle}}`,
        body: `Hey {{attendeeName}}!\n\nExciting news — the host approved your spot for {{eventTitle}}! Get ready for an amazing session.\n\nWhen: {{eventDate}}\nWhere: ${locationLine}\n\nBring your QR pass below for fast check-in at the door.\n\nCan't wait to see you there!\n${hostDisplay}`,
        enabled: true,
      },
      registrationRejected: {
        subject: `Update on your spot for {{eventTitle}}`,
        body: `Hey {{attendeeName}},\n\nThank you so much for applying to join {{eventTitle}}!\n\nSpots filled up fast this round, so we couldn't fit everyone in and weren't able to approve your registration this time. Keep an eye out for our next event — we'd love to see you at an upcoming session!\n\nAll the best,\n${hostDisplay}`,
        enabled: true,
      },
      reminder3Days: {
        subject: `Only 3 days left until {{eventTitle}}!`,
        body: `Hey {{attendeeName}}!\n\nThe countdown is on — {{eventTitle}} kicks off in just 3 days!\n\nWhen: {{eventDate}}\nWhere: ${locationLine}${summaryBlock}\n\nCan't make it anymore? Cancel your spot on the event page so someone on the waitlist can jump in.\n\nSee you soon!\n${hostDisplay}`,
        enabled: true,
      },
      reminder1Day: {
        subject: `It's almost time — {{eventTitle}} is TOMORROW!`,
        body: `Hey {{attendeeName}}!\n\nJust 1 day to go until {{eventTitle}}!\n\nWhen: {{eventDate}}\nWhere: ${locationLine}\n\nGrab your QR ticket ahead of time and arrive a little early to connect before things kick off.\n\nExcited to host you!\n${hostDisplay}`,
        enabled: true,
      },
      reminder12Hours: {
        subject: `12 hours to go: Ready for {{eventTitle}}?`,
        body: `Hey {{attendeeName}}!\n\nOnly 12 hours left before doors open for {{eventTitle}}!\n\nWhen: {{eventDate}}\nWhere: ${locationLine}\n\nKeep your QR pass handy on your phone — see you very soon!\n\nCan't wait to see you there!\n${hostDisplay}`,
        enabled: true,
      },
      eventDayCheck: {
        subject: `Today's the big day — are we seeing you at {{eventTitle}}?`,
        body: `Hey {{attendeeName}}!\n\n{{eventTitle}} is happening TODAY at ${locationLine} ({{eventDate}})!\n\nHit a button below to confirm you're coming. If something came up and you can't make it, tap "No, Can't Make It" so we can notify the host right away and pass your spot to someone else!\n\nCheers,\n${hostDisplay}`,
        enabled: true,
      },
    },
  };

  return byTone[tone];
}

function buildLlmPrompt(
  input: GenerateEventEmailTemplatesInput,
  keysToGenerate: readonly EventEmailTemplateKey[]
): string {
  const details = {
    title: input.title,
    description: input.description ?? '',
    startDate: input.startDate ?? '',
    location: input.location ?? '',
    organizerName: input.organizerName ?? '',
    organizerCompany: input.organizerCompany ?? '',
    requiresApproval: !!input.requiresApproval,
    tone: input.tone ?? 'friendly',
  };

  const keySpec = keysToGenerate.map((k) => `- "${k}": ${KEY_DESCRIPTIONS[k]}`).join('\n');

  return `You are an expert event communications writer for TapByWisein.
Generate crisp, warm, high-clarity email templates (plain text body, no HTML tags, no markdown) for the event below.

Event context:
${JSON.stringify(details, null, 2)}

You MUST use these exact placeholders where appropriate so the mailer personalizes each send automatically:
{{attendeeName}}, {{eventTitle}}, {{eventDate}}, {{eventLocation}}, {{organizerName}}

For "eventDayCheck", clearly ask the attendee to click the confirmation buttons below the email to confirm whether they are attending or not attending today so the host can release unused spots.${input.variant ? `\nProvide a fresh, distinct phrasing variation (#${input.variant}).` : ''}

Generate ONLY valid JSON with a top-level object matching these exact keys:
${keySpec}

Each key MUST map to an object with:
{ "subject": string (<= 140 chars), "body": string (<= 1200 chars, plain text with \\n\\n paragraph breaks) }

Return raw JSON only.`;
}

function parseAiTemplatesJson(
  rawText: string,
  keys: readonly EventEmailTemplateKey[],
  fallback: Record<EventEmailTemplateKey, EventEmailTemplateItem>
): Partial<Record<EventEmailTemplateKey, EventEmailTemplateItem>> | null {
  try {
    const cleaned = rawText
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const parsed = JSON.parse(cleaned) as Record<string, unknown>;
    const out: Partial<Record<EventEmailTemplateKey, EventEmailTemplateItem>> = {};
    let validCount = 0;

    for (const key of keys) {
      const candidate = parsed[key] as { subject?: unknown; body?: unknown } | undefined;
      if (
        candidate &&
        typeof candidate.subject === 'string' &&
        candidate.subject.trim().length > 0 &&
        typeof candidate.body === 'string' &&
        candidate.body.trim().length > 0
      ) {
        out[key] = {
          subject: candidate.subject.trim().slice(0, 200),
          body: candidate.body.trim().slice(0, 4000),
          enabled: true,
        };
        validCount++;
      } else {
        out[key] = fallback[key];
      }
    }

    return validCount > 0 ? out : null;
  } catch {
    return null;
  }
}

async function generateWithGemini(
  prompt: string
): Promise<string | null> {
  if (!env.GEMINI_API_KEY) return null;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(env.GEMINI_MODEL)}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.6,
          responseMimeType: 'application/json',
        },
      }),
    });
    if (!res.ok) {
      logger.warn('Gemini template generation failed', { status: res.status });
      return null;
    }
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    return json.candidates?.[0]?.content?.parts?.[0]?.text ?? null;
  } catch (err) {
    logger.warn('Gemini template generation error', {
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function generateWithOpenAI(
  prompt: string
): Promise<string | null> {
  if (!env.OPENAI_API_KEY) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: env.OPENAI_MODEL,
        temperature: 0.6,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content: 'You generate JSON email templates for events. Return valid JSON only.',
          },
          { role: 'user', content: prompt },
        ],
      }),
    });
    if (!res.ok) {
      logger.warn('OpenAI template generation failed', { status: res.status });
      return null;
    }
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return json.choices?.[0]?.message?.content ?? null;
  } catch (err) {
    logger.warn('OpenAI template generation error', {
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function generateEventEmailTemplates(
  input: GenerateEventEmailTemplatesInput
): Promise<{
  templates: Partial<Record<EventEmailTemplateKey, EventEmailTemplateItem>>;
  source: 'gemini' | 'openai' | 'template';
}> {
  const keys = input.templateKey ? [input.templateKey] : EVENT_EMAIL_TEMPLATE_KEYS;
  const fallback = buildFallbackTemplates(input);
  const prompt = buildLlmPrompt(input, keys);

  if (env.GEMINI_API_KEY) {
    const raw = await generateWithGemini(prompt);
    const parsed = raw ? parseAiTemplatesJson(raw, keys, fallback) : null;
    if (parsed) return { templates: parsed, source: 'gemini' };
  }

  if (env.OPENAI_API_KEY) {
    const raw = await generateWithOpenAI(prompt);
    const parsed = raw ? parseAiTemplatesJson(raw, keys, fallback) : null;
    if (parsed) return { templates: parsed, source: 'openai' };
  }

  const subset: Partial<Record<EventEmailTemplateKey, EventEmailTemplateItem>> = {};
  for (const key of keys) subset[key] = fallback[key];
  return { templates: subset, source: 'template' };
}
