import { Prisma } from '@prisma/client';
import crypto from 'crypto';
import prisma from '@config/database';
import { assertEntitled, entitlements } from '@config/entitlements';
import { NotFoundError, ForbiddenError, ConflictError, BadRequestError } from '@utils/errors';
import { parsePaginationQuery, buildPaginationMeta } from '@utils/pagination';
import { SCORE_VALUES } from '@config/constants';
import {
  CreateEventDto,
  UpdateEventDto,
  SearchEventsDto,
  RsvpGuestDto,
  SHORT_ANSWER_MAX_WORDS,
  LONG_ANSWER_MAX_WORDS,
} from './events.validation';
import { sendEmail, eventRsvpConfirmationEmail, escapeHtml } from '@utils/email';
import { resolveEventEmailContent } from '@utils/eventEmailTemplates';
import { env } from '@config/env';
import logger from '@utils/logger';
import gamificationService from '@modules/gamification/gamification.service';
import ambassadorsService from '@modules/ambassadors/ambassadors.service';
import notificationsService from '@modules/notifications/notifications.service';
import { hasFreeOption, resolveTiers } from '@utils/ticketPricing';
import { buildEventIcs } from '@utils/calendar';
import { assertRegistrationOpen } from '@utils/registrationWindow';
import paymentsService, { paymentsConfigured } from '@modules/payments/payments.service';

// Safe public shape for an event's organizer. Never `include` the full User
// row on an event — that exposes email/supabaseId/googleId on public endpoints.
const PUBLIC_ORGANIZER_SELECT = {
  id: true,
  username: true,
  profile: {
    select: { firstName: true, lastName: true, avatar: true, company: true },
  },
} as const;

// Same idea for the event row itself: checkInToken is the secret behind the
// venue's check-in poster QR, so it must never be sent on public endpoints
// (anyone holding it can self check-in remotely). Organizers get it from
// getOrCreateCheckInToken, which checks they own the event.
function withoutPrivateEventFields<
  T extends {
    checkInToken: string | null;
    checkInTokenExpiresAt: Date | null;
    emailTemplates?: unknown;
  },
>(event: T, includeOrganizerConfig = false) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { checkInToken, checkInTokenExpiresAt, emailTemplates, ...publicEvent } = event;
  return includeOrganizerConfig ? { ...publicEvent, emailTemplates } : publicEvent;
}

// Maps a Prisma User (with profile / founderCard / gamification eager-loaded)
// to the shape /auth/login returns. Used by guest RSVP auto-sign-in.
function buildAuthUser(
  user: Prisma.UserGetPayload<{
    include: {
      profile: true;
      founderCard: { select: { id: true; status: true; qrCodeUrl: true } };
      gamification: { select: { fkScore: true; level: true } };
    };
  }> | null
) {
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    role: user.role as 'ATTENDEE' | 'ORGANIZER' | 'ADMIN',
    tier: user.tier as 'FREE' | 'FOUNDER',
    isActive: user.isActive,
    isEmailVerified: user.isEmailVerified,
    profile: user.profile
      ? {
          firstName: user.profile.firstName,
          lastName: user.profile.lastName,
          avatar: user.profile.avatar,
          company: user.profile.company,
          position: user.profile.position,
          bio: user.profile.bio,
          location: user.profile.location,
          linkedin: user.profile.linkedin,
          twitter: user.profile.twitter,
          website: user.profile.website,
          skills: user.profile.skills,
          interests: user.profile.interests,
          lookingFor: user.profile.lookingFor,
        }
      : null,
    founderCard: user.founderCard
      ? {
          id: user.founderCard.id,
          status: user.founderCard.status,
          qrCodeUrl: user.founderCard.qrCodeUrl,
        }
      : null,
    gamification: user.gamification
      ? { fkScore: user.gamification.fkScore, level: user.gamification.level }
      : null,
  };
}

export class EventsService {
  private slugify(title: string): string {
    return title
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .slice(0, 80);
  }

  /**
   * Enforce the organizer's plan limits for hosting. No-op while billing is off,
   * so nothing changes until BILLING_ENABLED flips. One tier lookup covers both
   * caps: max active events (create only) and max attendees per event (capacity).
   */
  private async assertEventTierLimits(
    organizerId: string,
    opts: { capacity?: number; countActive?: boolean }
  ): Promise<void> {
    if (!env.BILLING_ENABLED) return;
    const { tier } = (await prisma.user.findUnique({
      where: { id: organizerId },
      select: { tier: true },
    })) ?? { tier: 'FREE' as const };
    const ent = entitlements(tier);

    if (opts.countActive && Number.isFinite(ent.maxActiveEvents)) {
      const active = await prisma.event.count({
        where: { organizerId, deletedAt: null, status: { in: ['PUBLISHED', 'DRAFT'] } },
      });
      if (active >= ent.maxActiveEvents) {
        throw new BadRequestError(
          `Your plan allows up to ${ent.maxActiveEvents} active events. Upgrade for more.`
        );
      }
    }

    if (
      opts.capacity !== undefined &&
      Number.isFinite(ent.maxAttendeesPerEvent) &&
      (opts.capacity === 0 || opts.capacity > ent.maxAttendeesPerEvent)
    ) {
      throw new BadRequestError(
        `Your plan allows up to ${ent.maxAttendeesPerEvent} attendees per event. Upgrade for more.`
      );
    }
  }

  async createEvent(organizerId: string, dto: CreateEventDto) {
    // Hosting is a paid-organizer entitlement; Lite is capped on active events.
    // No-ops while billing is off.
    await assertEntitled(organizerId, 'canHost');
    await this.assertEventTierLimits(organizerId, { capacity: dto.capacity, countActive: true });

    // Only allow linking an event to a community the organizer actually owns.
    if (dto.communityId) {
      const owned = await prisma.community.findFirst({
        where: { id: dto.communityId, organizerId, deletedAt: null },
        select: { id: true },
      });
      if (!owned) throw new BadRequestError('Community not found or not owned by you');
    }

    // Auto-generate slug if not provided. Date.now() alone collides when two
    // events are created in the same millisecond; the DB has a UNIQUE index on
    // slug, so on P2002 we retry with a random 4-char suffix.
    let slug = dto.slug;
    if (!slug) {
      const base = this.slugify(dto.title);
      slug = `${base}-${Date.now().toString(36)}`;
    }

    let event;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        event = await this.tryCreateEvent(organizerId, dto, slug);
        break;
      } catch (err) {
        const code = (err as { code?: string }).code;
        if (code === 'P2002' && attempt < 4) {
          const rand = Math.random().toString(36).slice(2, 6);
          slug = `${this.slugify(dto.title)}-${rand}`;
          continue;
        }
        throw err;
      }
    }
    if (!event) throw new Error('Failed to create event after slug retries');
    return event;
  }

  private normalizeQuestionOptions(
    type: 'TEXT' | 'TEXTAREA' | 'SELECT' | 'YES_NO' | 'MULTIPLE_CHOICE',
    options?: string[]
  ): string[] | undefined {
    if (type === 'MULTIPLE_CHOICE' || type === 'SELECT') return options ?? [];
    if (type === 'YES_NO') return ['Yes', 'No'];
    return undefined;
  }

  private async tryCreateEvent(organizerId: string, dto: CreateEventDto, slug: string) {
    const event = await prisma.event.create({
      data: {
        organizerId,
        organizerName: dto.organizerName?.trim() || null,
        organizerCompany: dto.organizerCompany?.trim() || null,
        title: dto.title,
        description: dto.description,
        startDate: dto.startDate,
        endDate: dto.endDate,
        locationType: dto.type,
        address: dto.location?.address ?? null,
        city: dto.location?.city ?? null,
        state: dto.location?.state ?? null,
        country: dto.location?.country ?? null,
        pincode: dto.location?.pincode ?? null,
        meetingUrl: dto.location?.meetingUrl ?? null,
        latitude: dto.location?.latitude ?? null,
        longitude: dto.location?.longitude ?? null,
        placeId: dto.location?.placeId ?? null,
        capacity: dto.capacity,
        ticketPrice: dto.ticketPrice !== undefined ? new Prisma.Decimal(dto.ticketPrice) : null,
        coverImage: dto.coverImage ?? null,
        tags: dto.tags ?? [],
        category: dto.category ?? null,
        theme: dto.theme ?? 'default',
        slug,
        requiresApproval: dto.requiresApproval ?? false,
        waitlistEnabled: dto.waitlistEnabled ?? true,
        visibility: dto.visibility ?? 'PUBLIC',
        timezone: dto.timezone ?? 'UTC',
        ticketTypes: dto.ticketTypes ? JSON.parse(JSON.stringify(dto.ticketTypes)) : undefined,
        emailTemplates: dto.emailTemplates ? JSON.parse(JSON.stringify(dto.emailTemplates)) : undefined,
        communityId: dto.communityId ?? null,
        status: 'DRAFT',
        ...(dto.questions && dto.questions.length > 0 && {
          questions: {
            create: dto.questions.map((q, idx) => ({
              prompt: q.prompt,
              type: q.type,
              options: this.normalizeQuestionOptions(q.type, q.options),
              required: q.required ?? false,
              position: q.position ?? idx,
            })),
          },
        }),
        ...(dto.speakers && dto.speakers.length > 0 && {
          speakers: {
            create: dto.speakers.map((s, idx) => ({
              name: s.name,
              title: s.title?.trim() || null,
              company: s.company?.trim() || null,
              bio: s.bio?.trim() || null,
              position: s.position ?? idx,
            })),
          },
        }),
      },
      include: { organizer: { select: PUBLIC_ORGANIZER_SELECT } },
    });

    return event;
  }

  async updateEvent(eventId: string, organizerId: string, dto: UpdateEventDto) {
    const event = await prisma.event.findFirst({
      where: { id: eventId, deletedAt: null },
    });

    if (!event) throw new NotFoundError('Event');
    if (event.organizerId !== organizerId) {
      throw new ForbiddenError('You do not have permission to update this event');
    }
    if (event.status === 'CANCELLED') {
      throw new BadRequestError('Cannot update a cancelled event');
    }

    // Don't let an edit raise capacity beyond the organizer's plan cap.
    await this.assertEventTierLimits(organizerId, { capacity: dto.capacity });

    if (dto.communityId) {
      const owned = await prisma.community.findFirst({
        where: { id: dto.communityId, organizerId, deletedAt: null },
        select: { id: true },
      });
      if (!owned) throw new BadRequestError('Community not found or not owned by you');
    }

    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.event.update({
        where: { id: eventId },
        data: {
          ...(dto.title !== undefined && { title: dto.title }),
          ...(dto.description !== undefined && { description: dto.description }),
          ...(dto.organizerName !== undefined && { organizerName: dto.organizerName?.trim() || null }),
          ...(dto.organizerCompany !== undefined && { organizerCompany: dto.organizerCompany?.trim() || null }),
          ...(dto.startDate !== undefined && { startDate: dto.startDate }),
          ...(dto.endDate !== undefined && { endDate: dto.endDate }),
          ...(dto.type !== undefined && { locationType: dto.type }),
          ...(dto.location?.address !== undefined && { address: dto.location.address }),
          ...(dto.location?.city !== undefined && { city: dto.location.city }),
          ...(dto.location?.state !== undefined && { state: dto.location.state }),
          ...(dto.location?.country !== undefined && { country: dto.location.country }),
          ...(dto.location?.pincode !== undefined && { pincode: dto.location.pincode }),
          ...(dto.location?.meetingUrl !== undefined && { meetingUrl: dto.location.meetingUrl }),
          ...(dto.location?.latitude !== undefined && { latitude: dto.location.latitude }),
          ...(dto.location?.longitude !== undefined && { longitude: dto.location.longitude }),
          ...(dto.location?.placeId !== undefined && { placeId: dto.location.placeId }),
          ...(dto.capacity !== undefined && { capacity: dto.capacity }),
          ...(dto.ticketPrice !== undefined && {
            ticketPrice: dto.ticketPrice === null ? null : new Prisma.Decimal(dto.ticketPrice),
          }),
          ...(dto.coverImage !== undefined && { coverImage: dto.coverImage || null }),
          ...(dto.tags !== undefined && { tags: dto.tags }),
          ...(dto.category !== undefined && { category: dto.category }),
          ...(dto.theme !== undefined && { theme: dto.theme }),
          ...(dto.requiresApproval !== undefined && { requiresApproval: dto.requiresApproval }),
          ...(dto.waitlistEnabled !== undefined && { waitlistEnabled: dto.waitlistEnabled }),
          ...(dto.visibility !== undefined && { visibility: dto.visibility }),
          ...(dto.timezone !== undefined && { timezone: dto.timezone }),
          ...(dto.communityId !== undefined && { communityId: dto.communityId || null }),
          ...(dto.ticketTypes !== undefined && {
            ticketTypes: dto.ticketTypes === null ? Prisma.JsonNull : JSON.parse(JSON.stringify(dto.ticketTypes)),
          }),
          ...(dto.emailTemplates !== undefined && {
            emailTemplates:
              dto.emailTemplates === null ? Prisma.JsonNull : JSON.parse(JSON.stringify(dto.emailTemplates)),
          }),
        },
        include: { organizer: { select: PUBLIC_ORGANIZER_SELECT } },
      });

      if (dto.questions !== undefined) {
        const existing = await tx.eventQuestion.findMany({
          where: { eventId },
          select: { id: true },
        });
        const existingIds = new Set(existing.map((q) => q.id));
        const keepIds = dto.questions
          .map((q) => q.id)
          .filter((qid): qid is string => !!qid && existingIds.has(qid));

        await tx.eventQuestion.deleteMany({
          where: { eventId, ...(keepIds.length > 0 ? { id: { notIn: keepIds } } : {}) },
        });

        for (let idx = 0; idx < dto.questions.length; idx++) {
          const q = dto.questions[idx];
          const opts = this.normalizeQuestionOptions(q.type, q.options);
          if (q.id && existingIds.has(q.id)) {
            await tx.eventQuestion.update({
              where: { id: q.id },
              data: {
                prompt: q.prompt,
                type: q.type,
                options: opts ?? Prisma.JsonNull,
                required: q.required ?? false,
                position: q.position ?? idx,
              },
            });
          } else {
            await tx.eventQuestion.create({
              data: {
                eventId,
                prompt: q.prompt,
                type: q.type,
                options: opts,
                required: q.required ?? false,
                position: q.position ?? idx,
              },
            });
          }
        }
      }

      if (dto.speakers !== undefined) {
        const existing = await tx.eventSpeaker.findMany({
          where: { eventId },
          select: { id: true },
        });
        const existingIds = new Set(existing.map((s) => s.id));
        const keepIds = dto.speakers
          .map((s) => s.id)
          .filter((sid): sid is string => !!sid && existingIds.has(sid));

        await tx.eventSpeaker.deleteMany({
          where: { eventId, ...(keepIds.length > 0 ? { id: { notIn: keepIds } } : {}) },
        });

        for (let idx = 0; idx < dto.speakers.length; idx++) {
          const s = dto.speakers[idx];
          const speakerData = {
            name: s.name,
            title: s.title?.trim() || null,
            company: s.company?.trim() || null,
            bio: s.bio?.trim() || null,
            position: s.position ?? idx,
          };
          if (s.id && existingIds.has(s.id)) {
            await tx.eventSpeaker.update({
              where: { id: s.id },
              data: speakerData,
            });
          } else {
            await tx.eventSpeaker.create({
              data: { eventId, ...speakerData },
            });
          }
        }
      }

      return saved;
    });

    return updated;
  }

  async deleteEvent(eventId: string, organizerId: string): Promise<void> {
    const event = await prisma.event.findFirst({
      where: { id: eventId, deletedAt: null },
    });

    if (!event) throw new NotFoundError('Event');
    if (event.organizerId !== organizerId) {
      throw new ForbiddenError('You do not have permission to delete this event');
    }
    // Delete is only for drafts. Published/active events must be CANCELLED
    // (which notifies attendees + refunds paid tickets), never silently deleted.
    if (event.status !== 'DRAFT') {
      throw new BadRequestError(
        'Only draft events can be deleted. Use "Cancel event" to take down a published event.'
      );
    }

    await prisma.event.update({
      where: { id: eventId },
      data: { deletedAt: new Date() },
    });
  }

  async getEvent(eventIdOrSlug: string, userId?: string) {
    // Accept either the UUID or the human-friendly slug (/e/founder-coffee-meetup).
    // Branch on a UUID regex so a slug that *looks* like a UUID prefix doesn't
    // collide with an actual UUID match. Slug is fully unique by index.
    const looksLikeUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      eventIdOrSlug
    );
    const where = looksLikeUuid
      ? { id: eventIdOrSlug, deletedAt: null }
      : { slug: eventIdOrSlug, deletedAt: null };
    const event = await prisma.event.findFirst({
      where,
      include: {
        organizer: { select: PUBLIC_ORGANIZER_SELECT },
        _count: { select: { registrations: { where: { status: { not: 'CANCELLED' } } } } },
      },
    });

    if (!event) throw new NotFoundError('Event');

    // The three follow-ups only need event.id — one round-trip wave, not three
    // (each serialized query pays cross-region Render↔Supabase latency).
    const [registration, tierCounts, connectionsCount] = await Promise.all([
      userId
        ? prisma.eventRegistration.findUnique({
            where: { eventId_userId: { eventId: event.id, userId } },
          })
        : Promise.resolve(null),
      // Per-tier sold counts (non-cancelled) so the public page can show "Sold out".
      prisma.eventRegistration.groupBy({
        by: ['ticketTierId'],
        where: { eventId: event.id, status: { not: 'CANCELLED' }, ticketTierId: { not: null } },
        _count: { _all: true },
      }),
      // Connections made at this event — social proof on the public page.
      prisma.connection.count({
        where: { eventId: event.id, status: 'ACCEPTED' },
      }),
    ]);

    const registrationStatus = registration?.status ?? null;
    const registrationPaymentStatus = registration?.paymentStatus ?? null;
    const soldByTier: Record<string, number> = {};
    for (const t of tierCounts) if (t.ticketTierId) soldByTier[t.ticketTierId] = t._count._all;

    return {
      ...withoutPrivateEventFields(event, !!userId && event.organizerId === userId),
      registeredCount: event._count.registrations,
      registrationStatus,
      registrationPaymentStatus,
      soldByTier,
      connectionsCount,
    };
  }

  async listEvents(dto: SearchEventsDto) {
    const pagination = parsePaginationQuery({
      page: dto.page,
      limit: dto.limit,
      orderBy: dto.orderBy ?? 'startDate',
      orderDir: dto.orderDir,
    });

    const where: Prisma.EventWhereInput = {
      deletedAt: null,
      // Only PUBLIC events are discoverable in the browse list. PRIVATE and
      // UNLISTED events stay off every listing and are reachable only by their
      // direct link (getEvent has no visibility gate), which is exactly what
      // "private — nobody sees it unless they have the link" means.
      visibility: 'PUBLIC',
    };

    // Never list drafts publicly, even if the caller leaves `status` out (the
    // homepage does) or asks for DRAFT. Organizers see their own drafts in the
    // organizer dashboard. Same rule the community page uses.
    where.status = dto.status && dto.status !== 'DRAFT' ? dto.status : { not: 'DRAFT' };
    if (dto.type) where.locationType = dto.type;
    if (dto.category) where.category = { contains: dto.category, mode: 'insensitive' };
    if (dto.city) where.city = { contains: dto.city, mode: 'insensitive' };
    if (dto.country) where.country = { contains: dto.country, mode: 'insensitive' };

    if (dto.startDate || dto.endDate) {
      where.startDate = {};
      if (dto.startDate) where.startDate.gte = dto.startDate;
      if (dto.endDate) where.startDate.lte = dto.endDate;
    }

    if (dto.tags) {
      const tagList = dto.tags.split(',').map((t) => t.trim());
      where.tags = { hasSome: tagList };
    }

    if (dto.q) {
      where.OR = [
        { title: { contains: dto.q, mode: 'insensitive' } },
        { description: { contains: dto.q, mode: 'insensitive' } },
      ];
    }

    // "Events we both registered for" — drives the "Find at events" button
    // on a connection's card. Uses an AND of two `some` filters so an event
    // qualifies only when BOTH users have a non-cancelled registration row.
    if (dto.withUser && dto.viewerId) {
      where.AND = [
        ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
        { registrations: { some: { userId: dto.viewerId, status: { not: 'CANCELLED' } } } },
        { registrations: { some: { userId: dto.withUser, status: { not: 'CANCELLED' } } } },
      ];
    }

    // Free/paid filter (Discover toggle). Price can live in the scalar
    // `ticketPrice` OR inside the `ticketTypes` JSON tiers, so it can't be
    // expressed as a Prisma where clause. Resolve it in app code with the same
    // shared `resolveTiers` logic the UI + payments use (an event is "paid" iff
    // any enabled tier — or the derived ticketPrice tier — costs > 0), over the
    // already-narrowed set, then constrain the paginated query to matching ids.
    if (dto.price === 'paid' || dto.price === 'free') {
      const wantPaid = dto.price === 'paid';
      const candidates = await prisma.event.findMany({
        where,
        select: { id: true, ticketPrice: true, ticketTypes: true },
      });
      const matchingIds = candidates
        .filter((e) => resolveTiers(e).some((t) => t.price > 0) === wantPaid)
        .map((e) => e.id);
      where.id = { in: matchingIds };
    }

    const orderByField = dto.orderBy ?? 'startDate';
    const orderByDir = dto.orderDir ?? 'asc';

    const [events, total] = await Promise.all([
      prisma.event.findMany({
        where,
        include: {
          organizer: { select: PUBLIC_ORGANIZER_SELECT },
          _count: { select: { registrations: { where: { status: { not: 'CANCELLED' } } } } },
        },
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: { [orderByField]: orderByDir },
      }),
      prisma.event.count({ where }),
    ]);

    // Attach the signed-in viewer's registration status per event so browse/list
    // UIs render "Registered"/"Waitlisted" immediately (no separate lookup, and
    // it refreshes when the list query is invalidated after registering).
    const regByEvent = new Map<string, string>();
    if (dto.viewerId && events.length > 0) {
      const regs = await prisma.eventRegistration.findMany({
        where: { userId: dto.viewerId, eventId: { in: events.map((e) => e.id) } },
        select: { eventId: true, status: true },
      });
      for (const r of regs) regByEvent.set(r.eventId, r.status);
    }

    return {
      events: events.map((e) => ({
        ...withoutPrivateEventFields(e),
        registeredCount: e._count.registrations,
        spotsLeft: e.capacity > 0 ? Math.max(0, e.capacity - e._count.registrations) : null,
        registrationStatus: regByEvent.get(e.id) ?? null,
      })),
      pagination: buildPaginationMeta(total, pagination.page, pagination.limit),
    };
  }

  /**
   * Checks the answers to the host's questions before anything is saved, and
   * returns the ones to store (known questions, non-empty answers).
   * Throws if a required question is unanswered, including when no answers
   * were sent at all, or if a short/long answer exceeds its word limit.
   */
  private async validateRegistrationAnswers(
    eventId: string,
    answers: Array<{ questionId: string; answer: string }> | undefined
  ) {
    const given = (answers ?? []).filter((a) => a.answer.trim() !== '');
    const required = await prisma.eventQuestion.findMany({
      where: { eventId, required: true },
      select: { id: true, prompt: true },
    });
    const answeredIds = new Set(given.map((a) => a.questionId));
    const missing = required.filter((q) => !answeredIds.has(q.id));
    if (missing.length > 0) {
      throw new BadRequestError(
        `Please answer required question${missing.length === 1 ? '' : 's'}: ${missing
          .map((m) => `"${m.prompt}"`)
          .join(', ')}`
      );
    }
    if (given.length === 0) return [];
    const questions = await prisma.eventQuestion.findMany({
      where: { eventId, id: { in: given.map((a) => a.questionId) } },
      select: { id: true, prompt: true, type: true },
    });
    const questionById = new Map(questions.map((q) => [q.id, q]));
    const filtered = given.filter((a) => questionById.has(a.questionId));

    for (const item of filtered) {
      const q = questionById.get(item.questionId);
      if (!q?.type) continue;
      const wordCount = item.answer.trim().split(/\s+/).filter(Boolean).length;
      if (q.type === 'TEXT' && wordCount > SHORT_ANSWER_MAX_WORDS) {
        throw new BadRequestError(
          `Answer for "${q.prompt ?? 'Short answer'}" exceeds the ${SHORT_ANSWER_MAX_WORDS}-word limit (${wordCount} words).`
        );
      }
      if (q.type === 'TEXTAREA' && wordCount > LONG_ANSWER_MAX_WORDS) {
        throw new BadRequestError(
          `Answer for "${q.prompt ?? 'Long answer'}" exceeds the ${LONG_ANSWER_MAX_WORDS}-word limit (${wordCount} words).`
        );
      }
    }

    return filtered;
  }

  private async saveRegistrationAnswers(
    registrationId: string,
    answers: Array<{ questionId: string; answer: string }>
  ) {
    if (answers.length === 0) return;
    await prisma.registrationAnswer.createMany({
      data: answers.map((a) => ({
        registrationId,
        questionId: a.questionId,
        answer: a.answer.trim(),
      })),
      // One answer per question per registration; re-registering keeps the first.
      skipDuplicates: true,
    });
  }

  async registerForEvent(
    eventId: string,
    userId: string,
    answers?: Array<{ questionId: string; answer: string }>,
    referralCode?: string
  ) {
    const referredByAmbassadorId = await ambassadorsService.resolveReferralCode(referralCode);

    // PENDING_APPROVAL doesn't occupy a slot until accepted, so it must be
    // excluded from the count along with CANCELLED.
    const event = await prisma.event.findFirst({
      where: { id: eventId, deletedAt: null, status: 'PUBLISHED' },
      include: {
        _count: {
          select: {
            registrations: { where: { status: { notIn: ['CANCELLED', 'PENDING_APPROVAL'] } } },
          },
        },
      },
    });

    if (!event) throw new NotFoundError('Event');

    // No sign-ups after the registration deadline or once the event has ended.
    assertRegistrationOpen(event);

    // Paid events must go through the payment flow — unless the event requires
    // organizer approval first, in which case attendees submit a PENDING_APPROVAL
    // request now and pay only after the organizer approves them.
    if (paymentsConfigured() && !hasFreeOption(event) && !event.requiresApproval) {
      throw new BadRequestError(
        'This event requires a paid ticket. Please complete checkout to register.'
      );
    }

    const requiresApproval = event.requiresApproval;

    // Check required questions before creating anything. This used to run
    // after the registration was saved (so a failed check still registered
    // you) and only when some answers were sent (so sending none skipped it).
    const validAnswers = await this.validateRegistrationAnswers(eventId, answers);

    // Capacity guard (0 = unlimited). To prevent overselling under concurrent RSVPs we hold a
    // Postgres advisory lock for the event id while we check the count and
    // create the registration row; pg_advisory_xact_lock is released on COMMIT.
    if (event.capacity > 0 && event._count.registrations >= event.capacity && !requiresApproval) {
      // Add to waitlist instead — no capacity check needed, waitlist is unbounded.
      const registration = await prisma.eventRegistration.create({
        data: { eventId, userId, status: 'WAITLISTED', referredByAmbassadorId },
      });
      await this.saveRegistrationAnswers(registration.id, validAnswers);
      return { registration, message: 'You have been added to the waitlist' };
    }

    const existing = await prisma.eventRegistration.findUnique({
      where: { eventId_userId: { eventId, userId } },
    });

    if (existing) {
      if (existing.status === 'CANCELLED') {
        const newStatus = requiresApproval ? 'PENDING_APPROVAL' : 'REGISTERED';
        const updated = await prisma.eventRegistration.update({
          where: { id: existing.id },
          data: {
            status: newStatus,
            reminder3dSentAt: null,
            reminder1dSentAt: null,
            reminder12hSentAt: null,
            dayCheckSentAt: null,
            attendanceConfirmed: null,
            attendanceRespondedAt: null,
          },
        });
        await this.saveRegistrationAnswers(updated.id, validAnswers);
        if (requiresApproval) {
          this.sendRegistrationReceivedEmail(updated.id, true).catch((err) =>
            logger.warn('Failed to send registration received email', {
              registrationId: updated.id,
              err,
            })
          );
        } else {
          this.sendRegistrationConfirmation(updated.id, 'registrationSuccessful').catch((err) =>
            logger.warn('Failed to send re-registration confirmation', {
              registrationId: updated.id,
              err,
            })
          );
        }
        return {
          registration: updated,
          message: requiresApproval
            ? 'Request re-submitted — awaiting approval'
            : 'Registration re-activated',
        };
      }
      throw new ConflictError('You are already registered for this event');
    }

    const initialStatus = requiresApproval ? 'PENDING_APPROVAL' : 'REGISTERED';
    // Hold a Postgres advisory transaction lock keyed on the event id so two
    // concurrent RSVPs at capacity-1 can't both see "spot available" and both
    // create. The lock is released when the transaction commits/rolls back.
    const registration = await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        `SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))`,
        eventId
      );
      const currentCount = await tx.eventRegistration.count({
        where: { eventId, status: { notIn: ['CANCELLED', 'PENDING_APPROVAL'] } },
      });
      if (!requiresApproval && event.capacity > 0 && currentCount >= event.capacity) {
        return tx.eventRegistration.create({
          data: { eventId, userId, status: 'WAITLISTED', referredByAmbassadorId },
        });
      }
      return tx.eventRegistration.create({
        data: { eventId, userId, status: initialStatus, referredByAmbassadorId },
      });
    });

    await this.saveRegistrationAnswers(registration.id, validAnswers);

    if (requiresApproval) {
      // Notify the organizer there's a pending approval to review.
      notificationsService
        .createNotification(
          event.organizerId,
          'SYSTEM',
          'New registration awaiting approval',
          `Someone requested to attend "${event.title}".`,
          { eventId, registrationId: registration.id }
        )
        .catch(() => {});
      // Also confirm to the attendee that their registration has been received.
      this.sendRegistrationReceivedEmail(registration.id, true).catch((err) =>
        logger.warn('Failed to send registration received email', {
          registrationId: registration.id,
          err,
        })
      );
      return {
        registration,
        message: 'Request submitted — the organizer will review shortly',
      };
    }

    // Add FK score
    await gamificationService
      .addScore(userId, 'EVENT_REGISTERED', SCORE_VALUES.EVENT_REGISTERED, { eventId })
      .catch(() => {});

    // Create lead for organizer
    await prisma.lead.upsert({
      where: { eventId_attendeeId: { eventId, attendeeId: userId } },
      update: {},
      create: {
        eventId,
        attendeeId: userId,
        organizerId: event.organizerId,
        status: 'NEW',
      },
    });

    // Fire registration confirmation email with QR ticket attachment.
    this.sendRegistrationConfirmation(registration.id).catch((err) =>
      logger.error('Failed to send registration confirmation', {
        error: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : undefined,
        registrationId: registration.id,
      })
    );

    return { registration, message: 'Successfully registered for event' };
  }

  /**
   * Confirm a registration after a verified payment. Creates or re-activates the
   * registration as REGISTERED with payment metadata, awards score, creates the
   * organizer lead, and emails the QR ticket. Called by the payments module
   * after Razorpay signature verification.
   */
  async finalizePaidRegistration(args: {
    eventId: string;
    userId: string;
    amountPaid: number;
    ticketTierId?: string;
    ticketTierName?: string;
    couponCode?: string;
    referredByAmbassadorId?: string | null;
  }) {
    const {
      eventId,
      userId,
      amountPaid,
      ticketTierId,
      ticketTierName,
      couponCode,
      referredByAmbassadorId,
    } = args;
    const event = await prisma.event.findFirst({ where: { id: eventId, deletedAt: null } });
    if (!event) throw new NotFoundError('Event');

    const existing = await prisma.eventRegistration.findUnique({
      where: { eventId_userId: { eventId, userId } },
    });

    const data = {
      status: 'REGISTERED' as const,
      amountPaid: new Prisma.Decimal(amountPaid),
      paymentStatus: 'PAID' as const,
      ticketTierId: ticketTierId ?? null,
      ticketTierName: ticketTierName ?? null,
      couponCode: couponCode ?? null,
    };

    // Attribution is set once and never overwritten by a later payment finalize.
    const registration = existing
      ? await prisma.eventRegistration.update({
          where: { id: existing.id },
          data: {
            ...data,
            ...(!existing.referredByAmbassadorId && referredByAmbassadorId
              ? { referredByAmbassadorId }
              : {}),
          },
        })
      : await prisma.eventRegistration.create({
          data: {
            eventId,
            userId,
            referredByAmbassadorId: referredByAmbassadorId ?? null,
            ...data,
          },
        });

    // Award score + lead once — skip if the user was already a confirmed attendee.
    const wasUnconfirmed =
      !existing ||
      existing.status === 'CANCELLED' ||
      existing.status === 'WAITLISTED' ||
      existing.status === 'PENDING_APPROVAL';
    if (wasUnconfirmed) {
      await gamificationService
        .addScore(userId, 'EVENT_REGISTERED', SCORE_VALUES.EVENT_REGISTERED, { eventId })
        .catch(() => {});
      await prisma.lead.upsert({
        where: { eventId_attendeeId: { eventId, attendeeId: userId } },
        update: {},
        create: { eventId, attendeeId: userId, organizerId: event.organizerId, status: 'NEW' },
      });
    }

    this.sendRegistrationConfirmation(registration.id).catch((err) =>
      logger.error('Failed to send paid registration confirmation', {
        error: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : undefined,
        registrationId: registration.id,
      })
    );

    return registration;
  }

  /**
   * Called when an organizer approves a PENDING_APPROVAL registration. Awards
   * the registration score, creates the organizer lead, and emails the QR
   * ticket — the same perks a normal (non-curated) registration gets.
   */
  async onRegistrationApproved(registrationId: string): Promise<void> {
    const reg = await prisma.eventRegistration.findUnique({
      where: { id: registrationId },
      select: { id: true, userId: true, eventId: true, event: { select: { organizerId: true } } },
    });
    if (!reg) return;

    await gamificationService
      .addScore(reg.userId, 'EVENT_REGISTERED', SCORE_VALUES.EVENT_REGISTERED, {
        eventId: reg.eventId,
      })
      .catch(() => {});
    await prisma.lead
      .upsert({
        where: { eventId_attendeeId: { eventId: reg.eventId, attendeeId: reg.userId } },
        update: {},
        create: {
          eventId: reg.eventId,
          attendeeId: reg.userId,
          organizerId: reg.event.organizerId,
          status: 'NEW',
        },
      })
      .catch(() => {});

    this.sendRegistrationConfirmation(reg.id, 'registrationApproved').catch((err) =>
      logger.error('Failed to send approval confirmation', {
        error: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : undefined,
        registrationId: reg.id,
      })
    );
  }

  /**
   * Called when an organizer approves a PENDING_APPROVAL registration for a
   * PAID event. No ticket/QR is issued yet — the attendee receives a link to
   * complete payment, after which finalizePaidRegistration issues the ticket.
   */
  async sendApprovalPaymentEmail(registrationId: string): Promise<void> {
    const reg = await prisma.eventRegistration.findUnique({
      where: { id: registrationId },
      include: {
        event: { select: { id: true, slug: true, title: true } },
        user: { select: { email: true, profile: { select: { firstName: true } } } },
      },
    });
    if (!reg) return;

    const firstName = reg.user.profile?.firstName ?? 'there';
    const eventUrl = `${env.FRONTEND_URL.replace(/\/$/, '')}/e/${reg.event.slug ?? reg.event.id}`;
    const html = `<!doctype html><html><body style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#1e293b;max-width:560px;margin:0 auto;padding:24px">
      <h2 style="margin:0 0 12px">You're approved for ${reg.event.title}!</h2>
      <p>Hi ${firstName},</p>
      <p>The organizer has approved your registration request. Complete your ticket payment to confirm your spot and receive your QR entry ticket.</p>
      <p style="margin:24px 0">
        <a href="${eventUrl}" style="display:inline-block;padding:12px 24px;background:#1981FE;color:#fff;text-decoration:none;border-radius:8px;font-weight:600">Complete payment &amp; get ticket</a>
      </p>
      <p style="color:#64748b;font-size:13px">Your QR ticket will be emailed right after your payment succeeds.</p>
    </body></html>`;

    const { sendEmail } = await import('@utils/email');
    await sendEmail(reg.user.email, `Approved — complete payment for ${reg.event.title}`, html);
  }

  /**
   * Called when an organizer denies a PENDING_APPROVAL registration.
   */
  async onRegistrationRejected(registrationId: string): Promise<void> {
    const reg = await prisma.eventRegistration.findUnique({
      where: { id: registrationId },
      include: {
        event: {
          include: {
            organizer: {
              select: {
                id: true,
                email: true,
                profile: { select: { firstName: true, lastName: true, company: true } },
              },
            },
          },
        },
        user: {
          include: { profile: { select: { firstName: true, lastName: true } } },
        },
      },
    });
    if (!reg) return;

    const firstName = reg.user.profile?.firstName ?? 'there';
    const resolved = resolveEventEmailContent(reg.event, firstName, 'registrationRejected');
    if (!resolved.enabled) return;

    const { addEmailJob } = await import('@jobs/email.queue');
    await addEmailJob('registrationRejected', {
      to: reg.user.email,
      name: firstName,
      eventTitle: reg.event.title,
      eventDate: resolved.eventDate,
      eventUrl: resolved.eventUrl,
      customSubject: resolved.customSubject,
      customBodyHtml: resolved.customBodyHtml,
    });
  }

  private async sendRegistrationReceivedEmail(
    registrationId: string,
    requiresApproval: boolean
  ): Promise<void> {
    const reg = await prisma.eventRegistration.findUnique({
      where: { id: registrationId },
      include: {
        event: {
          include: {
            organizer: {
              select: {
                id: true,
                email: true,
                profile: { select: { firstName: true, lastName: true, company: true } },
              },
            },
          },
        },
        user: {
          include: { profile: { select: { firstName: true, lastName: true } } },
        },
      },
    });
    if (!reg) return;

    const firstName = reg.user.profile?.firstName ?? 'there';
    const resolved = resolveEventEmailContent(reg.event, firstName, 'registrationSuccessful');
    if (!resolved.enabled) return;

    const { addEmailJob } = await import('@jobs/email.queue');
    await addEmailJob('registrationReceived', {
      to: reg.user.email,
      name: firstName,
      eventTitle: reg.event.title,
      eventDate: resolved.eventDate,
      eventLocation: resolved.eventLocation,
      eventUrl: resolved.eventUrl,
      requiresApproval,
      customSubject: resolved.customSubject,
      customBodyHtml: resolved.customBodyHtml,
    });
  }

  /** Build and enqueue the confirmation email with an attached QR ticket. */
  private async sendRegistrationConfirmation(
    registrationId: string,
    templateKey: 'registrationSuccessful' | 'registrationApproved' = 'registrationSuccessful'
  ): Promise<void> {
    const reg = await prisma.eventRegistration.findUnique({
      where: { id: registrationId },
      include: {
        event: {
          include: {
            organizer: {
              select: {
                id: true,
                email: true,
                profile: { select: { firstName: true, lastName: true, company: true } },
              },
            },
          },
        },
        user: {
          include: { profile: { select: { firstName: true, lastName: true } } },
        },
      },
    });
    if (!reg) return;
    const qrModule = await import('@utils/qrcode');
    // Encode the registration id — organizer check-in scanner can resolve it.
    const qrPngBase64 = await qrModule.generateQrPng(`reg:${reg.id}`);
    const firstName = reg.user.profile?.firstName ?? 'there';
    const resolved = resolveEventEmailContent(reg.event, firstName, templateKey);

    // Which tier they registered for + its perks, so the confirmation shows
    // what the ticket actually includes (organizers already collect this at
    // event-creation time; it was just never surfaced in the email).
    const tiers = Array.isArray(reg.event.ticketTypes)
      ? (reg.event.ticketTypes as Array<{ id: string; benefits?: string[] }>)
      : [];
    const matchedTier = reg.ticketTierId ? tiers.find((t) => t.id === reg.ticketTierId) : undefined;

    const { addEmailJob } = await import('@jobs/email.queue');

    if (resolved.enabled) {
      // Breadcrumb so this path is traceable in prod logs: if you see this line
      // but no matching "Email sent" / "Failed to send" afterwards, the job was
      // enqueued but never processed (a dead queue consumer), not a Resend error.
      logger.info('Queuing registration confirmation', {
        registrationId: reg.id,
        to: reg.user.email,
        eventId: reg.event.id,
        templateKey,
      });
      const defaultSubject =
        templateKey === 'registrationApproved'
          ? `You're approved for ${reg.event.title}!`
          : `You're in: ${reg.event.title}`;
      await addEmailJob('eventRegistrationConfirmation', {
        to: reg.user.email,
        name: firstName,
        eventTitle: reg.event.title,
        eventDate: resolved.eventDate,
        eventLocation: resolved.eventLocation,
        eventUrl: resolved.eventUrl,
        qrPngBase64,
        ticketTierName: reg.ticketTierName ?? undefined,
        ticketBenefits: matchedTier?.benefits ?? undefined,
        customSubject: resolved.customSubject ?? defaultSubject,
        customBodyHtml: resolved.customBodyHtml,
      });
    }

    // Notify the organizer too — every confirmed-registration path (free,
    // paid, organizer-approved) routes through this one function, so this is
    // the single place to hook it. Best-effort and separate from the
    // attendee send above: a failure here must never affect their ticket
    // email. Skipped when the organizer registered for their own event.
    if (reg.event.organizer.id !== reg.userId) {
      const organizerName = reg.event.organizer.profile?.firstName ?? 'there';
      const attendeeName = reg.user.profile
        ? `${reg.user.profile.firstName} ${reg.user.profile.lastName}`.trim()
        : reg.user.email;
      const attendeesUrl = `${env.FRONTEND_URL}/organizer/events/${reg.event.id}`;
      addEmailJob('newRegistration', {
        to: reg.event.organizer.email,
        name: organizerName,
        eventTitle: reg.event.title,
        attendeeName,
        attendeesUrl,
        ticketTierName: reg.ticketTierName ?? undefined,
      }).catch((err) =>
        logger.warn('Failed to send organizer new-registration notification', {
          err,
          registrationId: reg.id,
        })
      );
    }
  }

  /**
   * Luma-style guest RSVP — unauthenticated user registers with email + name.
   *
   * One email = one account: if a user already exists for this email we attach
   * the registration to them (regardless of how they originally signed up —
   * password, OTP, or Google). If no user exists, we create one silently with
   * no password set and email-verified=true (the confirmation email doubles
   * as proof of inbox ownership).
   *
   * Returns the existing or new user's id along with the registration so the
   * frontend can choose to drop the user straight into a session if desired.
   */
  async rsvpGuest(eventId: string, dto: RsvpGuestDto) {
    const event = await prisma.event.findFirst({
      where: { id: eventId, deletedAt: null, status: 'PUBLISHED' },
    });
    if (!event) throw new NotFoundError('Event');

    // Both checked before the guest's account is created, so a closed event or a
    // missing answer doesn't leave a new account behind. registerForEvent
    // checks both again.
    assertRegistrationOpen(event);
    await this.validateRegistrationAnswers(eventId, dto.answers);

    // Find-or-create the user by email.
    let user = await prisma.user.findUnique({
      where: { email: dto.email },
      include: { profile: true },
    });

    let isNewUser = false;
    if (!user) {
      isNewUser = true;
      // Split the name into first + last on the first whitespace.
      const parts = dto.name.split(/\s+/);
      const firstName = parts[0] ?? dto.name;
      const lastName = parts.slice(1).join(' ') || firstName;

      user = await prisma.user.create({
        data: {
          email: dto.email,
          password: null,
          authProvider: 'guest-rsvp',
          isEmailVerified: true,
          role: 'ATTENDEE',
          profile: {
            create: { firstName, lastName },
          },
          gamification: { create: { fkScore: 0, level: 1 } },
        },
        include: { profile: true },
      });
    }

    if (!user.isActive || user.deletedAt) {
      throw new ForbiddenError('This account has been deactivated.');
    }

    // Idempotent guest RSVP: if this user is already registered for the
    // event, treat it as success rather than throwing. Two guests entering
    // the same email twice should both see "you're going" — not an error.
    let result;
    const alreadyRegistered = await prisma.eventRegistration.findUnique({
      where: { eventId_userId: { eventId, userId: user.id } },
    });
    if (alreadyRegistered && alreadyRegistered.status !== 'CANCELLED') {
      result = {
        registration: alreadyRegistered,
        message: "You're already going to this event",
      };
    } else {
      result = await this.registerForEvent(eventId, user.id, dto.answers);
    }

    // Security: if this email already has a password set, the account is
    // "claimed" — don't auto-sign-in anyone who can guess the email.
    // They'll get the confirmation email and can sign in normally. New /
    // passwordless accounts (created here or via prior guest-RSVP) keep
    // the smooth Luma auto-sign-in flow.
    const hasPassword = !!user.password;

    // Only send an extra RSVP reminder when they were already registered; a
    // fresh registerForEvent() call already queued the QR confirmation or
    // registration-received email above.
    if (alreadyRegistered && alreadyRegistered.status === 'REGISTERED') {
      const eventUrl = `${env.FRONTEND_URL}/e/${eventId}`;
      sendEmail(
        user.email,
        `You're going to ${event.title}`,
        eventRsvpConfirmationEmail(user.profile?.firstName ?? dto.name, event.title, eventUrl)
      ).catch((err: Error) =>
        logger.error('Failed to send RSVP confirmation', { email: user.email, error: err.message })
      );
    }

    // Auto-sign-in tokens removed — Supabase Auth handles session management.
    // Guests must sign in via Supabase (email/password or Google) to manage their registration.
    const tokens: null = null;
    let authUser: ReturnType<typeof buildAuthUser> | null = null;

    if (!hasPassword) {
      const fullUser = await prisma.user.findUnique({
        where: { id: user.id },
        include: {
          profile: true,
          founderCard: { select: { id: true, status: true, qrCodeUrl: true } },
          gamification: { select: { fkScore: true, level: true } },
        },
      });
      authUser = buildAuthUser(fullUser);
    }

    return {
      ...result,
      isNewUser,
      userEmail: user.email,
      user: authUser,
      tokens,
      requiresSignIn: hasPassword,
    };
  }

  async cancelRegistration(
    eventId: string,
    userId: string,
    opts?: { skipGenericOrganizerNotification?: boolean }
  ): Promise<{ promotedUserId: string | null }> {
    const registration = await prisma.eventRegistration.findUnique({
      where: { eventId_userId: { eventId, userId } },
    });

    if (!registration) throw new NotFoundError('Registration');
    if (registration.status === 'CANCELLED') {
      throw new BadRequestError('Registration is already cancelled');
    }

    const wasRegistered =
      registration.status === 'REGISTERED' || registration.status === 'ATTENDED';

    // Cancel + promote oldest WAITLISTED in a single transaction. Uses
    // FOR UPDATE SKIP LOCKED so two concurrent cancellations can't double-promote.
    const promotedUserId: string | null = await prisma.$transaction(async (tx) => {
      await tx.eventRegistration.update({
        where: { id: registration.id },
        data: { status: 'CANCELLED' },
      });

      if (!wasRegistered) return null;

      const rows = await tx.$queryRaw<Array<{ id: string; userId: string }>>`
        SELECT "id", "userId"
        FROM "event_registrations"
        WHERE "eventId" = ${eventId} AND "status" = 'WAITLISTED'
        ORDER BY "registeredAt" ASC
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      `;
      if (rows.length === 0) return null;
      await tx.eventRegistration.update({
        where: { id: rows[0].id },
        data: { status: 'REGISTERED' },
      });
      return rows[0].userId;
    });

    if (promotedUserId) {
      // Notify + email outside the transaction (network I/O can't run inside a
      // Prisma interactive transaction). The DB promotion is already committed,
      // so failures here are best-effort — we log them so they're visible.
      try {
        const event = await prisma.event.findUnique({ where: { id: eventId } });
        const promotedUser = await prisma.user.findUnique({
          where: { id: promotedUserId },
          select: { email: true, profile: { select: { firstName: true } } },
        });
        if (event && promotedUser) {
          notificationsService
            .createNotification(
              promotedUserId,
              'SYSTEM',
              "You're off the waitlist!",
              `A spot just opened for "${event.title}" and you're now confirmed.`,
              { eventId }
            )
            .catch((err) =>
              logger.warn('Failed to notify waitlist-promoted user', { promotedUserId, err })
            );
          const { addEmailJob } = await import('@jobs/email.queue');
          const date = new Date(event.startDate).toLocaleString('en-IN', {
            dateStyle: 'medium',
            timeStyle: 'short',
            timeZone: event.timezone ?? 'Asia/Kolkata',
          });
          await addEmailJob('waitlistPromoted', {
            to: promotedUser.email,
            name: promotedUser.profile?.firstName ?? 'there',
            eventTitle: event.title,
            eventDate: date,
            eventUrl: `${env.FRONTEND_URL}/e/${event.id}`,
          });
        }
      } catch (err) {
        logger.warn('Failed to notify waitlist-promoted user', { promotedUserId, err });
      }
    }

    // Notify the organizer that an attendee dropped (so they can follow up /
    // backfill). Best-effort; never blocks the cancel.
    if (!opts?.skipGenericOrganizerNotification) {
      try {
        const event = await prisma.event.findUnique({
          where: { id: eventId },
          select: { organizerId: true, title: true },
        });
        const attendee = await prisma.user.findUnique({
          where: { id: userId },
          select: { profile: { select: { firstName: true, lastName: true } } },
        });
        if (event) {
          const who = attendee?.profile
            ? `${attendee.profile.firstName} ${attendee.profile.lastName}`.trim()
            : 'An attendee';
          await notificationsService
            .createNotification(
              event.organizerId,
              'SYSTEM',
              'A registration was cancelled',
              `${who} cancelled their registration for "${event.title}".`,
              { eventId, userId }
            )
            .catch(() => {});
        }
      } catch (err) {
        logger.warn('Failed to notify organizer of cancellation', { eventId, err });
      }
    }

    // Refund a paid ticket on cancellation (best-effort; Razorpay only).
    if (registration.paymentStatus === 'PAID') {
      try {
        const refunded = await paymentsService.refundForRegistration(registration.id);
        if (refunded) {
          await prisma.eventRegistration
            .update({ where: { id: registration.id }, data: { paymentStatus: 'REFUNDED' } })
            .catch(() => {});
        }
      } catch (err) {
        logger.warn('Failed to refund cancelled paid registration', {
          registrationId: registration.id,
          err,
        });
      }
    }

    return { promotedUserId };
  }

  async getAttendanceCheckInfo(token: string) {
    const reg = await prisma.eventRegistration.findUnique({
      where: { attendanceToken: token },
      include: {
        user: { select: { profile: { select: { firstName: true, lastName: true } } } },
        event: {
          select: {
            id: true,
            title: true,
            startDate: true,
            endDate: true,
            timezone: true,
            locationType: true,
            address: true,
            city: true,
            country: true,
            coverImage: true,
            status: true,
            deletedAt: true,
          },
        },
      },
    });
    if (!reg || reg.event.deletedAt) throw new NotFoundError('Attendance invitation');

    const attendeeName = reg.user.profile
      ? `${reg.user.profile.firstName} ${reg.user.profile.lastName}`.trim()
      : 'Guest';

    return {
      registrationId: reg.id,
      status: reg.status,
      attendanceConfirmed: reg.attendanceConfirmed,
      attendanceRespondedAt: reg.attendanceRespondedAt,
      attendeeName,
      event: {
        id: reg.event.id,
        title: reg.event.title,
        startDate: reg.event.startDate,
        endDate: reg.event.endDate,
        timezone: reg.event.timezone,
        locationType: reg.event.locationType,
        address: reg.event.address,
        city: reg.event.city,
        country: reg.event.country,
        coverImage: reg.event.coverImage,
        status: reg.event.status,
      },
    };
  }

  async respondToAttendanceCheck(token: string, response: 'attending' | 'not_attending') {
    const reg = await prisma.eventRegistration.findUnique({
      where: { attendanceToken: token },
      include: {
        user: {
          select: {
            email: true,
            profile: { select: { firstName: true, lastName: true } },
          },
        },
        event: {
          include: {
            organizer: {
              select: {
                id: true,
                email: true,
                profile: { select: { firstName: true, lastName: true } },
              },
            },
          },
        },
      },
    });
    if (!reg || reg.event.deletedAt) throw new NotFoundError('Attendance invitation');
    if (reg.event.status === 'CANCELLED') {
      throw new BadRequestError('This event has been cancelled');
    }

    if (response === 'attending') {
      if (reg.status === 'CANCELLED') {
        throw new BadRequestError('This registration has already been cancelled');
      }
      await prisma.eventRegistration.update({
        where: { id: reg.id },
        data: {
          attendanceConfirmed: true,
          attendanceRespondedAt: new Date(),
        },
      });
      return {
        status: reg.status,
        attendanceConfirmed: true,
        waitlistPromoted: false,
        message: "Thanks for confirming! We look forward to seeing you today.",
      };
    }

    if (reg.status === 'ATTENDED' || reg.checkedIn) {
      throw new BadRequestError('You have already checked in to this event');
    }

    await prisma.eventRegistration.update({
      where: { id: reg.id },
      data: {
        attendanceConfirmed: false,
        attendanceRespondedAt: new Date(),
      },
    });

    let promotedUserId: string | null = null;
    if (reg.status !== 'CANCELLED') {
      const cancelResult = await this.cancelRegistration(reg.eventId, reg.userId, {
        skipGenericOrganizerNotification: true,
      });
      promotedUserId = cancelResult.promotedUserId;

      const attendeeName = reg.user.profile
        ? `${reg.user.profile.firstName} ${reg.user.profile.lastName}`.trim() || reg.user.email
        : reg.user.email;
      const organizerName = reg.event.organizer.profile?.firstName?.trim() || 'there';

      notificationsService
        .createNotification(
          reg.event.organizerId,
          'SYSTEM',
          'Spot released from event-day check',
          promotedUserId
            ? `${attendeeName} confirmed they cannot attend "${reg.event.title}" today. Their spot was automatically filled from the waitlist.`
            : `${attendeeName} confirmed they cannot attend "${reg.event.title}" today. Their registration was cancelled so the spot is open for others.`,
          { eventId: reg.eventId, userId: reg.userId }
        )
        .catch(() => {});

      const { addEmailJob } = await import('@jobs/email.queue');
      addEmailJob('hostAttendanceDeclined', {
        to: reg.event.organizer.email,
        name: organizerName,
        attendeeName,
        eventTitle: reg.event.title,
        attendeesUrl: `${env.FRONTEND_URL}/organizer/events/${reg.eventId}/guests`,
        waitlistPromoted: !!promotedUserId,
      }).catch((err) =>
        logger.warn('Failed to email host about declined event-day check', {
          eventId: reg.eventId,
          registrationId: reg.id,
          err,
        })
      );
    }

    return {
      status: 'CANCELLED' as const,
      attendanceConfirmed: false,
      waitlistPromoted: !!promotedUserId,
      message: 'Thanks for letting us know. Your spot has been released and the host has been notified.',
    };
  }

  async getMyEvents(userId: string, page?: number, limit?: number) {
    const pagination = parsePaginationQuery({ page, limit });

    const [registrations, total] = await Promise.all([
      prisma.eventRegistration.findMany({
        where: { userId },
        include: {
          event: {
            include: {
              organizer: { select: PUBLIC_ORGANIZER_SELECT },
            },
          },
        },
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: { registeredAt: 'desc' },
      }),
      prisma.eventRegistration.count({ where: { userId } }),
    ]);

    return {
      registrations,
      pagination: buildPaginationMeta(total, pagination.page, pagination.limit),
    };
  }

  async getOrganizerEvents(organizerId: string, page?: number, limit?: number) {
    const pagination = parsePaginationQuery({ page, limit });

    const [events, total] = await Promise.all([
      prisma.event.findMany({
        where: { organizerId, deletedAt: null },
        include: {
          _count: { select: { registrations: { where: { status: { not: 'CANCELLED' } } } } },
        },
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.event.count({ where: { organizerId, deletedAt: null } }),
    ]);

    return {
      events: events.map((e) => ({ ...e, registeredCount: e._count.registrations })),
      pagination: buildPaginationMeta(total, pagination.page, pagination.limit),
    };
  }

  async getEventAttendees(eventId: string, organizerId: string, page?: number, limit?: number) {
    const event = await prisma.event.findFirst({
      where: { id: eventId, organizerId, deletedAt: null },
    });

    if (!event) throw new NotFoundError('Event');

    const pagination = parsePaginationQuery({ page, limit });

    const [registrations, total] = await Promise.all([
      prisma.eventRegistration.findMany({
        where: { eventId, status: { not: 'CANCELLED' } },
        include: {
          user: {
            include: {
              profile: {
                select: {
                  firstName: true,
                  lastName: true,
                  avatar: true,
                  company: true,
                  position: true,
                  email: true,
                },
              },
            },
          },
        },
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: { registeredAt: 'desc' },
      }),
      prisma.eventRegistration.count({ where: { eventId, status: { not: 'CANCELLED' } } }),
    ]);

    return {
      attendees: registrations,
      pagination: buildPaginationMeta(total, pagination.page, pagination.limit),
    };
  }

  /** Public list of an event's custom registration questions. */
  async listEventQuestions(eventId: string) {
    return prisma.eventQuestion.findMany({
      where: { eventId },
      orderBy: { position: 'asc' },
    });
  }

  /** Public speaker bios + agenda — anyone viewing the event can see these. */
  async listSpeakers(eventId: string) {
    return prisma.eventSpeaker.findMany({
      where: { eventId },
      orderBy: { position: 'asc' },
    });
  }

  async listAgenda(eventId: string) {
    return prisma.eventAgendaItem.findMany({
      where: { eventId },
      include: {
        speaker: { select: { id: true, name: true, avatar: true } },
      },
      orderBy: { startsAt: 'asc' },
    });
  }

  /**
   * Public, aggregate-only "impact report" for an event — the shareable
   * networking-ROI summary an organizer can send to sponsors. Exposes NO
   * attendee PII (only counts + rates), so it's safe on an unauthenticated
   * route. Only available for published (non-draft) events.
   */
  /** Validate a coupon code at checkout — returns the discount if usable. Public. */
  async validateCoupon(eventId: string, code: string) {
    const coupon = await prisma.coupon.findUnique({
      where: { eventId_code: { eventId, code: code.trim().toUpperCase() } },
    });
    if (!coupon || !coupon.isActive) throw new NotFoundError('Coupon');
    if (coupon.expiresAt && new Date() > coupon.expiresAt)
      throw new BadRequestError('Coupon has expired');
    if (coupon.maxUses !== null && coupon.usedCount >= coupon.maxUses) {
      throw new BadRequestError('Coupon usage limit reached');
    }
    return { discountPct: coupon.discountPct, code: coupon.code };
  }

  async getEventImpactReport(eventId: string, viewerId?: string, viewerRole?: string) {
    const event = await prisma.event.findFirst({
      where: { id: eventId, deletedAt: null },
      select: {
        id: true,
        title: true,
        status: true,
        startDate: true,
        endDate: true,
        city: true,
        locationType: true,
        coverImage: true,
        theme: true,
        organizerId: true,
        organizerName: true,
        organizerCompany: true,
        organizer: { select: PUBLIC_ORGANIZER_SELECT },
      },
    });
    if (!event) throw new NotFoundError('Event');
    if (event.status === 'DRAFT' && event.organizerId !== viewerId && viewerRole !== 'ADMIN') {
      throw new NotFoundError('Event');
    }
    // Impact reports are a paid organizer feature (no-op while billing is off).
    await assertEntitled(event.organizerId, 'impactReports');

    const [connections, taps, registrations, connectionRows] = await Promise.all([
      prisma.connection.count({ where: { eventId } }),
      prisma.eventTap.count({ where: { eventId } }),
      prisma.eventRegistration.findMany({
        where: { eventId, status: { not: 'CANCELLED' } },
        select: { userId: true, checkedIn: true },
      }),
      prisma.connection.findMany({
        where: { eventId },
        select: { requesterId: true, receiverId: true },
      }),
    ]);

    // Per-attendee connection tally (drives the "% who networked" funnel).
    const tally = new Map<string, number>();
    for (const c of connectionRows) {
      tally.set(c.requesterId, (tally.get(c.requesterId) ?? 0) + 1);
      tally.set(c.receiverId, (tally.get(c.receiverId) ?? 0) + 1);
    }
    const registered = registrations.length;
    const checkedIn = registrations.filter((r) => r.checkedIn).length;
    const networkedBase = checkedIn || registered; // % of people actually present
    const madeAtLeast = (n: number) =>
      registrations.filter((r) => (tally.get(r.userId) ?? 0) >= n).length;
    const madeOne = madeAtLeast(1);
    const madeThree = madeAtLeast(3);
    const avgConnectionsPerAttendee =
      registered === 0 ? 0 : Math.round((connections / registered) * 10) / 10;

    const pct = (num: number, den: number) => (den === 0 ? 0 : Math.round((num / den) * 100));

    return {
      event,
      metrics: {
        registered,
        checkedIn,
        connections,
        taps,
        madeOneConnection: madeOne,
        madeThreeConnections: madeThree,
        avgConnectionsPerAttendee,
        checkInRate: pct(checkedIn, registered),
        networkedRate: pct(madeOne, networkedBase),
        superConnectorRate: pct(madeThree, networkedBase),
        scanToConnectionRate: taps === 0 ? null : Math.round((connections / taps) * 100),
      },
      generatedAt: new Date().toISOString(),
    };
  }

  /** Toggle a saved-event bookmark for the user. Idempotent. */
  async toggleSave(eventId: string, userId: string, save: boolean) {
    if (save) {
      await prisma.savedEvent.upsert({
        where: { userId_eventId: { userId, eventId } },
        create: { userId, eventId },
        update: {},
      });
    } else {
      await prisma.savedEvent
        .delete({ where: { userId_eventId: { userId, eventId } } })
        .catch(() => {});
    }
    return { saved: save };
  }

  async listSavedEvents(userId: string, page?: number, limit?: number) {
    const pagination = parsePaginationQuery({ page, limit });
    // Filter out saves whose underlying event has been soft-deleted; the join
    // would otherwise leak deleted events into the user's saved list.
    const where = { userId, event: { deletedAt: null } } as const;
    const [rows, total] = await Promise.all([
      prisma.savedEvent.findMany({
        where,
        include: {
          event: {
            include: {
              organizer: { select: PUBLIC_ORGANIZER_SELECT },
              _count: { select: { registrations: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: pagination.skip,
        take: pagination.limit,
      }),
      prisma.savedEvent.count({ where }),
    ]);
    return {
      events: rows.map((s) => s.event),
      pagination: buildPaginationMeta(total, pagination.page, pagination.limit),
    };
  }

  /**
   * Lazily mint a check-in token on first request. Stable thereafter so
   * organizers can print posters with the same URL for the lifetime of the
   * event.
   */
  async getOrCreateCheckInToken(eventId: string, organizerId: string): Promise<string> {
    const event = await prisma.event.findFirst({
      where: { id: eventId, organizerId, deletedAt: null },
      select: { id: true, checkInToken: true, endDate: true },
    });
    if (!event) throw new NotFoundError('Event');
    if (event.checkInToken) return event.checkInToken;

    const { randomShortToken } = await import('@utils/slug');
    const token = randomShortToken(9);
    // Token expires 6 hours after the event's scheduled end so it can't be
    // photographed and re-used at unrelated events months later.
    const expiresAt = new Date(event.endDate.getTime() + 6 * 60 * 60 * 1000);
    await prisma.event.update({
      where: { id: eventId },
      data: { checkInToken: token, checkInTokenExpiresAt: expiresAt },
    });
    return token;
  }

  /**
   * Self check-in — attendee scans the event's check-in poster QR. The token
   * is bearer (whoever has the URL can use it) BUT the writer is always the
   * authenticated user, so leakage means "anonymous person can mark
   * themselves checked in," not "anyone can check anyone in." Service
   * verifies the user is registered for the event.
   */
  async selfCheckIn(token: string, userId: string) {
    const event = await prisma.event.findUnique({
      where: { checkInToken: token },
      select: { id: true, title: true, status: true, deletedAt: true, checkInTokenExpiresAt: true },
    });
    if (!event || event.deletedAt) throw new NotFoundError('Event');
    if (event.status === 'CANCELLED') {
      throw new BadRequestError('This event has been cancelled');
    }
    if (event.checkInTokenExpiresAt && event.checkInTokenExpiresAt < new Date()) {
      throw new BadRequestError('This check-in link has expired');
    }

    const reg = await prisma.eventRegistration.findUnique({
      where: { eventId_userId: { eventId: event.id, userId } },
    });
    if (!reg || reg.status === 'CANCELLED') {
      throw new ForbiddenError('You need to register for this event before checking in');
    }
    if (reg.checkedIn) {
      return { event, registration: reg, alreadyCheckedIn: true };
    }

    const updated = await prisma.eventRegistration.update({
      where: { id: reg.id },
      data: {
        checkedIn: true,
        checkedInAt: new Date(),
        status: 'ATTENDED',
      },
    });

    await gamificationService
      .addScore(userId, 'EVENT_ATTENDED', SCORE_VALUES.EVENT_ATTENDED, {
        eventId: event.id,
      })
      .catch(() => {});

    return { event, registration: updated, alreadyCheckedIn: false };
  }

  /**
   * Attendee-facing event roster — visible only to people who are registered
   * for the event (or its organizer/admin). Returns minimal public-safe fields
   * plus eventRole so VIP/Speaker badges can be rendered on the frontend.
   */
  async listAttendeesForAttendee(
    eventId: string,
    viewerId: string,
    viewerRole: 'ATTENDEE' | 'ORGANIZER' | 'ADMIN',
    page?: number,
    limit?: number
  ) {
    const event = await prisma.event.findFirst({
      where: { id: eventId, deletedAt: null },
      select: { id: true, organizerId: true, visibility: true },
    });
    if (!event) throw new NotFoundError('Event');

    const isOrganizer = event.organizerId === viewerId || viewerRole === 'ADMIN';
    if (!isOrganizer) {
      const reg = await prisma.eventRegistration.findUnique({
        where: { eventId_userId: { eventId, userId: viewerId } },
        select: { id: true, status: true },
      });
      if (!reg || reg.status === 'CANCELLED') {
        throw new ForbiddenError('Only registered attendees can see who else is attending');
      }
    }

    const pagination = parsePaginationQuery({ page, limit });

    const [registrations, total] = await Promise.all([
      prisma.eventRegistration.findMany({
        where: { eventId, status: { not: 'CANCELLED' } },
        include: {
          user: {
            include: {
              profile: {
                select: {
                  firstName: true,
                  lastName: true,
                  avatar: true,
                  company: true,
                  position: true,
                  location: true,
                },
              },
              founderCard: { select: { id: true, status: true, publicSlug: true } },
              gamification: { select: { fkScore: true, level: true } },
            },
          },
        },
        // Sort role-rank first (VIP/Speaker before Attendee), then by checked-in
        // status, then by registration time. Postgres respects this ordering.
        orderBy: [{ eventRole: 'asc' }, { checkedIn: 'desc' }, { registeredAt: 'asc' }],
        skip: pagination.skip,
        take: pagination.limit,
      }),
      prisma.eventRegistration.count({ where: { eventId, status: { not: 'CANCELLED' } } }),
    ]);

    const attendees = registrations.map((r) => ({
      registrationId: r.id,
      userId: r.userId,
      eventRole: r.eventRole,
      checkedIn: r.checkedIn,
      checkedInAt: r.checkedInAt,
      registeredAt: r.registeredAt,
      user: {
        id: r.user.id,
        email: isOrganizer || r.userId === viewerId ? r.user.email : undefined,
        profile: r.user.profile,
        founderCard: r.user.founderCard,
        gamification: r.user.gamification,
      },
    }));

    return {
      attendees,
      pagination: buildPaginationMeta(total, pagination.page, pagination.limit),
    };
  }

  /**
   * Co-attendee suggestions ranked by skill / interest / lookingFor overlap.
   * Limit = 10. Excludes self, already-connected, and already-pending requests.
   */
  async getEventSuggestions(eventId: string, viewerId: string, limit = 10) {
    const event = await prisma.event.findFirst({
      where: { id: eventId, deletedAt: null },
      select: { id: true, organizerId: true },
    });
    if (!event) throw new NotFoundError('Event');

    // The viewer-scoped reads are independent — one round-trip wave. The
    // registered-attendee gate is checked after; wasted work on a 403 is far
    // cheaper than three extra serialized cross-region round trips per call.
    const [viewerReg, viewerProfile, existing, blocks] = await Promise.all([
      prisma.eventRegistration.findUnique({
        where: { eventId_userId: { eventId, userId: viewerId } },
        select: { id: true, status: true },
      }),
      prisma.profile.findUnique({
        where: { userId: viewerId },
        select: { skills: true, interests: true, lookingFor: true },
      }),
      prisma.connection.findMany({
        where: {
          OR: [{ requesterId: viewerId }, { receiverId: viewerId }],
        },
        select: { requesterId: true, receiverId: true },
      }),
      // Hide anyone the viewer has blocked, or who has blocked the viewer.
      prisma.blockedUser.findMany({
        where: { OR: [{ blockerId: viewerId }, { blockedId: viewerId }] },
        select: { blockerId: true, blockedId: true },
      }),
    ]);

    const isOrganizer = event.organizerId === viewerId;
    if ((!viewerReg || viewerReg.status === 'CANCELLED') && !isOrganizer) {
      throw new ForbiddenError('Suggestions are only available to registered attendees');
    }

    const skills = viewerProfile?.skills ?? [];
    const interests = viewerProfile?.interests ?? [];
    const lookingFor = viewerProfile?.lookingFor ?? [];
    const exclude = new Set<string>([viewerId]);
    for (const c of existing) {
      exclude.add(c.requesterId);
      exclude.add(c.receiverId);
    }
    for (const b of blocks) {
      exclude.add(b.blockerId);
      exclude.add(b.blockedId);
    }

    const pool = await prisma.eventRegistration.findMany({
      where: {
        eventId,
        status: { not: 'CANCELLED' },
        userId: { notIn: Array.from(exclude) },
      },
      include: {
        user: {
          include: {
            profile: {
              select: {
                firstName: true,
                lastName: true,
                avatar: true,
                company: true,
                position: true,
                skills: true,
                interests: true,
                lookingFor: true,
              },
            },
            founderCard: { select: { status: true, publicSlug: true } },
            gamification: { select: { fkScore: true, level: true } },
          },
        },
      },
      take: 200,
    });

    const intersect = (a: string[], b: string[]) => a.filter((x) => b.includes(x));

    const ranked = pool
      .map((r) => {
        const p = r.user.profile;
        const commonSkills = p ? intersect(skills, p.skills ?? []) : [];
        const commonInterests = p ? intersect(interests, p.interests ?? []) : [];
        // I'm looking-for x; they have skills x → high signal
        const youWantTheirSkills = p ? intersect(lookingFor, p.skills ?? []) : [];
        // They're looking for what I offer → powers "they want someone like you"
        const theyWantYourSkills = p ? intersect(p.lookingFor ?? [], skills) : [];
        const score =
          2 * commonSkills.length +
          1.5 * commonInterests.length +
          3 * youWantTheirSkills.length +
          3 * theyWantYourSkills.length;
        return {
          registration: r,
          score,
          commonSkills,
          commonInterests,
          youWantTheirSkills,
          theyWantYourSkills,
        };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);

    return ranked.map(({ registration: r, score, ...reasons }) => ({
      userId: r.userId,
      eventRole: r.eventRole,
      score,
      // Why this person surfaced — the UI renders these as match chips.
      ...reasons,
      user: {
        id: r.user.id,
        profile: r.user.profile,
        founderCard: r.user.founderCard,
        gamification: r.user.gamification,
      },
    }));
  }

  async publishEvent(eventId: string, organizerId: string) {
    const event = await prisma.event.findFirst({
      where: { id: eventId, organizerId, deletedAt: null },
    });

    if (!event) throw new NotFoundError('Event');
    if (event.status !== 'DRAFT') {
      throw new BadRequestError('Only draft events can be published');
    }

    return prisma.event.update({
      where: { id: eventId },
      data: { status: 'PUBLISHED' },
    });
  }

  async cancelEvent(eventId: string, organizerId: string): Promise<void> {
    const event = await prisma.event.findFirst({
      where: { id: eventId, organizerId, deletedAt: null },
    });

    if (!event) throw new NotFoundError('Event');
    if (event.status === 'CANCELLED') {
      throw new BadRequestError('Event is already cancelled');
    }

    await prisma.event.update({
      where: { id: eventId },
      data: { status: 'CANCELLED' },
    });

    // All non-cancelled registrations (incl. paid + waitlist).
    const registrations = await prisma.eventRegistration.findMany({
      where: { eventId, status: { not: 'CANCELLED' } },
      select: {
        id: true,
        userId: true,
        paymentStatus: true,
        user: { select: { email: true, profile: { select: { firstName: true } } } },
      },
    });

    const userIds = registrations.map((r) => r.userId);
    if (userIds.length > 0) {
      await notificationsService
        .sendBulkNotification(
          userIds,
          'SYSTEM',
          'Event Cancelled',
          `The event "${event.title}" has been cancelled.`,
          { eventId }
        )
        .catch(() => {});
    }

    // Email everyone + refund any paid tickets (best-effort, sequential to be
    // gentle on the Razorpay API).
    const { addEmailJob } = await import('@jobs/email.queue');
    const eventUrl = `${env.FRONTEND_URL}/e/${event.slug ?? event.id}`;
    for (const reg of registrations) {
      if (reg.user?.email) {
        addEmailJob('eventBlast', {
          to: reg.user.email,
          name: reg.user.profile?.firstName ?? 'there',
          subject: `Cancelled: ${event.title}`,
          // Event titles are user-supplied — escape them before HTML interpolation.
          bodyHtml: `<p>We're sorry — <strong>${escapeHtml(event.title)}</strong> has been cancelled by the organizer.</p>${reg.paymentStatus === 'PAID' ? '<p>Your ticket will be refunded to your original payment method.</p>' : ''}<p><a href="${eventUrl}">View event</a></p>`,
        }).catch(() => {});
      }
      if (reg.paymentStatus === 'PAID') {
        await paymentsService.refundForRegistration(reg.id).catch(() => {});
      }
    }
  }

  // Bot user-agent regex — matches the common crawlers without a dependency.
  private static BOT_UA =
    /bot|crawler|spider|crawling|preview|whatsapp|slackbot|twitterbot|facebookexternalhit|linkedinbot/i;

  /**
   * Record a public event-page view. Upserts on (eventId, sessionId) so repeat
   * loads from the same session are a no-op. Anonymous viewers are tracked by
   * session cookie; authed viewers also get userId. Bot UAs are flagged.
   */
  async trackPageView(
    eventId: string,
    opts: {
      sessionId?: string;
      userId?: string | null;
      ip?: string;
      userAgent?: string;
      referrer?: string;
    }
  ) {
    if (!opts.sessionId) return; // No session cookie → silently skip
    const event = await prisma.event.findFirst({
      where: { id: eventId, deletedAt: null },
      select: { id: true },
    });
    if (!event) return;

    const ipHash = opts.ip
      ? crypto
          .createHash('sha256')
          .update(`${opts.ip}|${new Date().toISOString().slice(0, 10)}`)
          .digest('hex')
          .slice(0, 32)
      : null;
    const isBot = opts.userAgent ? EventsService.BOT_UA.test(opts.userAgent) : false;

    await prisma.eventPageView.upsert({
      where: { eventId_sessionId: { eventId, sessionId: opts.sessionId } },
      update: {
        userId: opts.userId ?? undefined,
        userAgent: opts.userAgent,
        referrer: opts.referrer,
      },
      create: {
        eventId,
        sessionId: opts.sessionId,
        userId: opts.userId ?? null,
        ipHash,
        userAgent: opts.userAgent,
        referrer: opts.referrer,
        isBot,
      },
    });
  }

  /** Visitor summary for organizers — total views + authed visitors who haven't registered. */
  async listVisitors(eventId: string, callerId: string) {
    const event = await prisma.event.findFirst({
      where: { id: eventId, deletedAt: null },
      select: { id: true, organizerId: true },
    });
    if (!event) throw new NotFoundError('Event');
    const isCoorganizer =
      event.organizerId === callerId
        ? true
        : !!(await prisma.eventCoorganizer.findFirst({
            where: { eventId, userId: callerId },
            select: { id: true },
          }));
    if (!isCoorganizer) throw new ForbiddenError('You cannot view visitors for this event');

    const [totalViews, uniqueAuthed, anonViews] = await Promise.all([
      prisma.eventPageView.count({ where: { eventId, isBot: false } }),
      prisma.eventPageView.findMany({
        where: { eventId, isBot: false, userId: { not: null } },
        select: { userId: true },
        distinct: ['userId'],
      }),
      prisma.eventPageView.count({ where: { eventId, isBot: false, userId: null } }),
    ]);

    const authedIds = uniqueAuthed.map((v) => v.userId!).filter(Boolean);
    const registeredIds = authedIds.length
      ? (
          await prisma.eventRegistration.findMany({
            where: { eventId, userId: { in: authedIds } },
            select: { userId: true },
          })
        ).map((r) => r.userId)
      : [];
    const registeredSet = new Set(registeredIds);

    const authedVisitors = authedIds.length
      ? await prisma.user.findMany({
          where: { id: { in: authedIds }, deletedAt: null, isActive: true },
          include: {
            profile: {
              select: {
                firstName: true,
                lastName: true,
                avatar: true,
                company: true,
                position: true,
              },
            },
          },
        })
      : [];

    return {
      totalViews,
      uniqueAuthedVisitors: authedVisitors.length,
      uniqueAnonVisitors: anonViews,
      authedVisitors: authedVisitors.map((u) => ({
        id: u.id,
        email: u.email,
        username: u.username,
        profile: u.profile,
        registered: registeredSet.has(u.id),
      })),
    };
  }

  /**
   * Event as an .ics (VCALENDAR) download — "Add to calendar". Any published
   * (non-draft) event; the payload only contains what the public event page
   * already shows.
   */
  async getEventCalendar(eventId: string): Promise<string> {
    const event = await prisma.event.findFirst({
      where: { id: eventId, deletedAt: null, status: { not: 'DRAFT' } },
      select: {
        id: true,
        title: true,
        description: true,
        startDate: true,
        endDate: true,
        locationType: true,
        address: true,
        city: true,
        state: true,
        country: true,
        meetingUrl: true,
        slug: true,
      },
    });
    if (!event) throw new NotFoundError('Event');

    const location =
      event.locationType === 'VIRTUAL'
        ? event.meetingUrl || 'Online'
        : [event.address, event.city, event.state, event.country].filter(Boolean).join(', ') ||
          'Venue TBD';

    return buildEventIcs({
      uid: event.id,
      title: event.title,
      // Plain-text-ish trim: calendar clients render DESCRIPTION as text.
      description: event.description?.slice(0, 1000),
      location,
      url: `${env.FRONTEND_URL}/e/${event.slug ?? event.id}`,
      start: event.startDate,
      end: event.endDate,
    });
  }

  // ── Post-event feedback + NPS (roadmap #8) ──────────────────────────────────

  /** Attendees only, once the event has started; upsert so feedback is editable. */
  async submitFeedback(
    eventId: string,
    userId: string,
    input: { rating: number; nps?: number; comment?: string }
  ) {
    const rating = Math.round(Number(input.rating));
    if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
      throw new BadRequestError('Rating must be between 1 and 5');
    }
    let nps: number | null = null;
    if (input.nps !== undefined && input.nps !== null) {
      nps = Math.round(Number(input.nps));
      if (!Number.isFinite(nps) || nps < 0 || nps > 10) {
        throw new BadRequestError('NPS must be between 0 and 10');
      }
    }

    const event = await prisma.event.findFirst({
      where: { id: eventId, deletedAt: null },
      select: { startDate: true },
    });
    if (!event) throw new NotFoundError('Event');
    if (event.startDate > new Date()) {
      throw new BadRequestError('You can leave feedback once the event has started');
    }

    const reg = await prisma.eventRegistration.findUnique({
      where: { eventId_userId: { eventId, userId } },
      select: { status: true, checkedIn: true },
    });
    if (!reg || reg.status === 'CANCELLED' || (!reg.checkedIn && reg.status !== 'ATTENDED')) {
      throw new ForbiddenError('Only attendees who went to this event can leave feedback');
    }

    const comment = input.comment?.trim().slice(0, 2000) || null;
    return prisma.eventFeedback.upsert({
      where: { eventId_userId: { eventId, userId } },
      create: { eventId, userId, rating, nps, comment },
      update: { rating, nps, comment },
    });
  }

  /** The viewer's own feedback for an event (or null). */
  async getMyFeedback(eventId: string, userId: string) {
    return prisma.eventFeedback.findUnique({
      where: { eventId_userId: { eventId, userId } },
      select: { rating: true, nps: true, comment: true, updatedAt: true },
    });
  }

  /** Organizer-only aggregate: response count, avg rating, NPS, recent comments. */
  async getFeedbackSummary(eventId: string, organizerId: string) {
    const event = await prisma.event.findFirst({
      where: { id: eventId, organizerId, deletedAt: null },
      select: { id: true },
    });
    if (!event) throw new NotFoundError('Event');

    const rows = await prisma.eventFeedback.findMany({
      where: { eventId },
      select: {
        rating: true,
        nps: true,
        comment: true,
        createdAt: true,
        user: { select: { profile: { select: { firstName: true, lastName: true } } } },
      },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });

    const count = rows.length;
    const avgRating = count > 0 ? rows.reduce((s, r) => s + r.rating, 0) / count : null;
    const npsRows = rows.filter((r) => r.nps !== null) as Array<
      { nps: number } & (typeof rows)[number]
    >;
    // NPS = %promoters (9–10) − %detractors (0–6).
    const npsScore =
      npsRows.length > 0
        ? Math.round(
            ((npsRows.filter((r) => r.nps >= 9).length - npsRows.filter((r) => r.nps <= 6).length) /
              npsRows.length) *
              100
          )
        : null;

    return {
      count,
      avgRating: avgRating !== null ? Math.round(avgRating * 10) / 10 : null,
      npsScore,
      npsResponses: npsRows.length,
      comments: rows
        .filter((r) => r.comment)
        .slice(0, 50)
        .map((r) => ({
          rating: r.rating,
          comment: r.comment,
          createdAt: r.createdAt,
          name: r.user.profile
            ? `${r.user.profile.firstName} ${r.user.profile.lastName}`.trim()
            : 'Attendee',
        })),
    };
  }

  // ── Duplicate event (roadmap #7 — run a meetup again) ───────────────────────

  /**
   * Clone an event into a fresh DRAFT the organizer can adjust and publish.
   * Copies content/settings; never copies registrations, payments or stats.
   */
  async duplicateEvent(eventId: string, organizerId: string) {
    const src = await prisma.event.findFirst({
      where: { id: eventId, organizerId, deletedAt: null },
      include: {
        questions: { orderBy: { position: 'asc' } },
        speakers: { orderBy: { position: 'asc' } },
        agendaItems: { orderBy: { startsAt: 'asc' } },
      },
    });
    if (!src) throw new NotFoundError('Event');

    const title = `${src.title} (Copy)`;
    let slug = `${this.slugify(title)}-${Date.now().toString(36)}`;

    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        return await prisma.$transaction(async (tx) => {
          const cloned = await tx.event.create({
            data: {
              organizerId,
              organizerName: src.organizerName,
              organizerCompany: src.organizerCompany,
              title,
              slug,
              description: src.description,
              startDate: src.startDate,
              endDate: src.endDate,
              locationType: src.locationType,
              address: src.address,
              city: src.city,
              state: src.state,
              country: src.country,
              pincode: src.pincode,
              meetingUrl: src.meetingUrl,
              latitude: src.latitude,
              longitude: src.longitude,
              placeId: src.placeId,
              capacity: src.capacity,
              ticketPrice: src.ticketPrice,
              ticketTypes: src.ticketTypes ?? undefined,
              emailTemplates: src.emailTemplates ?? undefined,
              coverImage: src.coverImage,
              tags: src.tags,
              category: src.category,
              theme: src.theme,
              requiresApproval: src.requiresApproval,
              waitlistEnabled: src.waitlistEnabled,
              visibility: src.visibility,
              timezone: src.timezone,
              registrationDeadline: src.registrationDeadline,
              communityId: src.communityId,
              status: 'DRAFT',
            },
          });

          const speakerIdMap = new Map<string, string>();
          for (const sp of src.speakers) {
            const created = await tx.eventSpeaker.create({
              data: {
                eventId: cloned.id,
                name: sp.name,
                title: sp.title,
                company: sp.company,
                bio: sp.bio,
                avatar: sp.avatar,
                position: sp.position,
              },
            });
            speakerIdMap.set(sp.id, created.id);
          }

          for (const item of src.agendaItems) {
            await tx.eventAgendaItem.create({
              data: {
                eventId: cloned.id,
                startsAt: item.startsAt,
                endsAt: item.endsAt,
                title: item.title,
                description: item.description,
                speakerId: item.speakerId ? (speakerIdMap.get(item.speakerId) ?? null) : null,
              },
            });
          }

          for (const q of src.questions) {
            await tx.eventQuestion.create({
              data: {
                eventId: cloned.id,
                prompt: q.prompt,
                type: q.type,
                options: q.options ?? undefined,
                required: q.required,
                position: q.position,
              },
            });
          }

          return cloned;
        });
      } catch (err) {
        if ((err as { code?: string }).code === 'P2002' && attempt < 4) {
          slug = `${this.slugify(title)}-${Math.random().toString(36).slice(2, 6)}`;
          continue;
        }
        throw err;
      }
    }
    throw new ConflictError('Could not generate a unique slug for the copy');
  }
}

export default new EventsService();
