import { env } from '@config/env';
import type {
  EventEmailTemplateItem,
  EventEmailTemplateKey,
  EventEmailTemplatesMap,
} from '@utils/aiEmail';
import {
  renderCustomEventTemplateBody,
  renderCustomEventTemplateSubject,
  type EventTemplateVars,
} from '@utils/email';

export interface EventEmailContext {
  id: string;
  title: string;
  startDate: Date | string;
  locationType: string;
  address?: string | null;
  city?: string | null;
  country?: string | null;
  meetingUrl?: string | null;
  timezone?: string | null;
  organizerName?: string | null;
  organizerCompany?: string | null;
  emailTemplates?: unknown;
  organizer?: {
    profile?: {
      firstName?: string | null;
      lastName?: string | null;
      company?: string | null;
    } | null;
  } | null;
}

export function formatEventLocationForEmail(event: EventEmailContext): string {
  if (event.locationType === 'VIRTUAL') {
    return event.meetingUrl?.trim() || 'Online';
  }
  const parts = [event.address, event.city, event.country]
    .map((p) => p?.trim())
    .filter((p): p is string => !!p);
  return parts.join(', ') || 'TBD';
}

export function formatEventDateForEmail(event: EventEmailContext): string {
  return new Date(event.startDate).toLocaleString('en-IN', {
    dateStyle: 'full',
    timeStyle: 'short',
    timeZone: event.timezone || 'Asia/Kolkata',
  });
}

export function resolveOrganizerDisplayName(event: EventEmailContext): string {
  if (event.organizerName?.trim()) return event.organizerName.trim();
  const first = event.organizer?.profile?.firstName?.trim() ?? '';
  const last = event.organizer?.profile?.lastName?.trim() ?? '';
  const full = `${first} ${last}`.trim();
  if (full) return full;
  if (event.organizerCompany?.trim()) return event.organizerCompany.trim();
  if (event.organizer?.profile?.company?.trim()) return event.organizer.profile.company.trim();
  return 'The Event Host';
}

export function parseEventEmailTemplates(raw: unknown): EventEmailTemplatesMap & { enabled?: boolean } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return raw as EventEmailTemplatesMap & { enabled?: boolean };
}

export function isAutomatedEmailsEnabled(raw: unknown): boolean {
  const map = parseEventEmailTemplates(raw);
  return map.enabled !== false;
}

export function isEventTemplateEnabled(raw: unknown, key: EventEmailTemplateKey): boolean {
  if (!isAutomatedEmailsEnabled(raw)) return false;
  const map = parseEventEmailTemplates(raw);
  const item = map[key];
  if (!item) return true;
  return item.enabled !== false;
}

export function resolveEventEmailContent(
  event: EventEmailContext,
  attendeeName: string,
  key: EventEmailTemplateKey
): {
  enabled: boolean;
  customSubject?: string;
  customBodyHtml?: string;
  eventDate: string;
  eventLocation: string;
  organizerName: string;
  eventUrl: string;
  templateVars: EventTemplateVars;
} {
  const eventDate = formatEventDateForEmail(event);
  const eventLocation = formatEventLocationForEmail(event);
  const organizerName = resolveOrganizerDisplayName(event);
  const eventUrl = `${env.FRONTEND_URL}/e/${event.id}`;

  const templateVars: EventTemplateVars = {
    attendeeName,
    eventTitle: event.title,
    eventDate,
    eventLocation,
    organizerName,
    eventUrl,
  };

  if (!isAutomatedEmailsEnabled(event.emailTemplates)) {
    return {
      enabled: false,
      eventDate,
      eventLocation,
      organizerName,
      eventUrl,
      templateVars,
    };
  }

  const map = parseEventEmailTemplates(event.emailTemplates);
  const tpl: EventEmailTemplateItem | undefined = map[key];
  if (!tpl) {
    return {
      enabled: true,
      eventDate,
      eventLocation,
      organizerName,
      eventUrl,
      templateVars,
    };
  }

  const enabled = tpl.enabled !== false;
  const customSubject = tpl.subject?.trim()
    ? renderCustomEventTemplateSubject(tpl.subject, templateVars)
    : undefined;
  const customBodyHtml = tpl.body?.trim()
    ? renderCustomEventTemplateBody(tpl.body, templateVars)
    : undefined;

  return {
    enabled,
    customSubject,
    customBodyHtml,
    eventDate,
    eventLocation,
    organizerName,
    eventUrl,
    templateVars,
  };
}
