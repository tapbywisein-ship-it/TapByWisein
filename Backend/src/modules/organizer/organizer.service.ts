import prisma from '@config/database';
import { assertEntitled } from '@config/entitlements';
import { NotFoundError, ForbiddenError, BadRequestError } from '@utils/errors';
import { parsePaginationQuery, buildPaginationMeta } from '@utils/pagination';
import { parseAttendeeCsv } from '@utils/csvImport';
import { sendEmail, inviteClaimEmail, plainTextToEmailHtml } from '@utils/email';
import { addEmailJob } from '@jobs/email.queue';
import authService from '@modules/auth/auth.service';
import logger from '@utils/logger';
import type { CreateSpeakerDto, CreateAgendaItemDto } from './organizer.validation';

export class OrganizerService {
  async getDashboardStats(organizerId: string) {
    // All eight reads are independent — issue them as ONE round-trip wave.
    // Each serialized DB query pays cross-region latency (Render ↔ Supabase),
    // so the sequential version made the dashboard several seconds slower.
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);

    const [
      totalEvents,
      upcomingEvents,
      totalRegistrations,
      totalLeads,
      recentEvents,
      revenueAgg,
      checkedInCount,
      recentRegs,
    ] = await Promise.all([
      prisma.event.count({ where: { organizerId, deletedAt: null } }),
      prisma.event.count({
        where: {
          organizerId,
          deletedAt: null,
          status: 'PUBLISHED',
          startDate: { gte: new Date() },
        },
      }),
      prisma.eventRegistration.count({
        where: {
          event: { organizerId },
          status: { not: 'CANCELLED' },
        },
      }),
      prisma.lead.count({ where: { organizerId } }),
      prisma.event.findMany({
        where: { organizerId, deletedAt: null },
        take: 5,
        orderBy: { createdAt: 'desc' },
        include: {
          _count: { select: { registrations: { where: { status: { not: 'CANCELLED' } } } } },
        },
      }),
      // Revenue: sum of amountPaid on non-cancelled registrations
      prisma.eventRegistration.aggregate({
        where: { event: { organizerId }, status: { not: 'CANCELLED' } },
        _sum: { amountPaid: true },
      }),
      prisma.eventRegistration.count({
        where: { event: { organizerId }, checkedIn: true },
      }),
      // Registration trend: last 7 days — fetch raw rows, bucket in JS
      prisma.eventRegistration.findMany({
        where: {
          event: { organizerId },
          status: { not: 'CANCELLED' },
          registeredAt: { gte: sevenDaysAgo },
        },
        select: { registeredAt: true },
      }),
    ]);

    const totalRevenue = Number(revenueAgg._sum.amountPaid ?? 0);
    const checkInRate =
      totalRegistrations > 0 ? Math.round((checkedInCount / totalRegistrations) * 100) : 0;

    const trendByDay: Record<string, number> = {};
    for (let i = 0; i < 7; i++) {
      const d = new Date(sevenDaysAgo);
      d.setDate(d.getDate() + i);
      trendByDay[d.toISOString().slice(0, 10)] = 0;
    }
    for (const row of recentRegs) {
      const day = new Date(row.registeredAt).toISOString().slice(0, 10);
      if (day in trendByDay) trendByDay[day]++;
    }
    const registrationTrend = Object.entries(trendByDay).map(([date, count]) => ({ date, count }));

    return {
      totalEvents,
      upcomingEvents,
      totalAttendees: totalRegistrations,
      totalLeads,
      totalRevenue,
      checkInRate,
      registrationTrend,
      recentEvents: recentEvents.map((e) => ({
        ...e,
        registeredCount: e._count.registrations,
      })),
    };
  }

  async getLeads(
    organizerId: string,
    filters: { status?: string; eventId?: string; search?: string },
    page?: number,
    limit?: number
  ) {
    const pagination = parsePaginationQuery({ page, limit });

    const where: Record<string, unknown> = { organizerId };

    if (filters.status) where.status = filters.status;
    if (filters.eventId) where.eventId = filters.eventId;

    if (filters.search) {
      where.attendee = {
        profile: {
          OR: [
            { firstName: { contains: filters.search, mode: 'insensitive' } },
            { lastName: { contains: filters.search, mode: 'insensitive' } },
            { company: { contains: filters.search, mode: 'insensitive' } },
          ],
        },
      };
    }

    const [leads, total] = await Promise.all([
      prisma.lead.findMany({
        where,
        include: {
          attendee: {
            include: {
              profile: {
                select: {
                  firstName: true,
                  lastName: true,
                  avatar: true,
                  company: true,
                  position: true,
                  linkedin: true,
                  twitter: true,
                  website: true,
                },
              },
            },
          },
          event: {
            select: { id: true, title: true, startDate: true },
          },
        },
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.lead.count({ where }),
    ]);

    return {
      leads: leads.map((lead) => ({
        ...lead,
        attendeeEmail: lead.attendee.email,
      })),
      pagination: buildPaginationMeta(total, pagination.page, pagination.limit),
    };
  }

  async updateLeadStatus(leadId: string, organizerId: string, status: string, notes?: string) {
    const lead = await prisma.lead.findUnique({ where: { id: leadId } });
    if (!lead) throw new NotFoundError('Lead');
    if (lead.organizerId !== organizerId) {
      throw new ForbiddenError('You do not have access to this lead');
    }

    return prisma.lead.update({
      where: { id: leadId },
      data: {
        status: status as 'NEW' | 'CONTACTED' | 'QUALIFIED' | 'CONVERTED' | 'ARCHIVED',
        notes: notes ?? lead.notes,
      },
    });
  }

  async exportLeads(organizerId: string, eventId?: string) {
    await assertEntitled(organizerId, 'contactExport');
    const where: Record<string, unknown> = { organizerId };
    if (eventId) where.eventId = eventId;

    const leads = await prisma.lead.findMany({
      where,
      include: {
        attendee: {
          include: {
            profile: true,
          },
        },
        event: {
          select: { id: true, title: true, startDate: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    // Enrich with networking context — the whole point of a TapByWisein lead vs
    // a plain contact: how engaged the lead was and what they're after.
    const eventIds = [...new Set(leads.map((l) => l.eventId))];
    const attendeeIds = [...new Set(leads.map((l) => l.attendeeId))];
    const [connections, regs] = await Promise.all([
      prisma.connection.findMany({
        where: { eventId: { in: eventIds } },
        select: { eventId: true, requesterId: true, receiverId: true },
      }),
      prisma.eventRegistration.findMany({
        where: { eventId: { in: eventIds }, userId: { in: attendeeIds } },
        select: { eventId: true, userId: true, checkedIn: true },
      }),
    ]);

    // Connections each attendee made, keyed per event they were a lead in.
    const connTally = new Map<string, number>();
    for (const c of connections) {
      if (!c.eventId) continue;
      const bump = (uid: string) => {
        const k = `${c.eventId}:${uid}`;
        connTally.set(k, (connTally.get(k) ?? 0) + 1);
      };
      bump(c.requesterId);
      bump(c.receiverId);
    }
    const checkedInMap = new Map<string, boolean>();
    for (const r of regs) checkedInMap.set(`${r.eventId}:${r.userId}`, r.checkedIn);

    return leads.map((lead) => {
      const p = lead.attendee.profile;
      const key = `${lead.eventId}:${lead.attendeeId}`;
      return {
        name: [p?.firstName, p?.lastName].filter(Boolean).join(' '),
        email: lead.attendee.email,
        company: p?.company ?? '',
        position: p?.position ?? '',
        phone: p?.phone ?? '',
        linkedin: p?.linkedin ?? '',
        twitter: p?.twitter ?? '',
        website: p?.website ?? '',
        interests: (p?.interests ?? []).join('; '),
        skills: (p?.skills ?? []).join('; '),
        lookingFor: (p?.lookingFor ?? []).join('; '),
        connectionsAtEvent: connTally.get(key) ?? 0,
        checkedIn: (checkedInMap.get(key) ?? false) ? 'Yes' : 'No',
        status: lead.status,
        notes: lead.notes ?? '',
        eventTitle: lead.event.title,
        eventDate: lead.event.startDate.toISOString(),
        addedAt: lead.createdAt.toISOString(),
      };
    });
  }

  async getAttendeeDirectory(
    organizerId: string,
    eventId?: string,
    page?: number,
    limit?: number,
    search?: string
  ) {
    const pagination = parsePaginationQuery({ page, limit });

    const where: Record<string, unknown> = {
      event: { organizerId, deletedAt: null },
      status: { not: 'CANCELLED' },
    };

    if (eventId) where.eventId = eventId;

    if (search) {
      where.user = {
        profile: {
          OR: [
            { firstName: { contains: search, mode: 'insensitive' } },
            { lastName: { contains: search, mode: 'insensitive' } },
            { company: { contains: search, mode: 'insensitive' } },
          ],
        },
      };
    }

    const [registrations, total] = await Promise.all([
      prisma.eventRegistration.findMany({
        where,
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
                  linkedin: true,
                  skills: true,
                },
              },
              founderCard: { select: { status: true } },
              gamification: { select: { fkScore: true, level: true } },
            },
          },
          event: { select: { id: true, title: true, startDate: true } },
        },
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: { registeredAt: 'desc' },
      }),
      prisma.eventRegistration.count({ where }),
    ]);

    return {
      attendees: registrations.map((r) => ({
        ...r,
        email: r.user.email,
      })),
      pagination: buildPaginationMeta(total, pagination.page, pagination.limit),
    };
  }

  async getEventAnalytics(eventId: string, organizerId: string) {
    const event = await prisma.event.findFirst({
      where: { id: eventId, organizerId, deletedAt: null },
    });

    if (!event) throw new NotFoundError('Event');

    const [
      totalRegistrations,
      attendedCount,
      cancelledCount,
      waitlistedCount,
      registrationsByDay,
      leadsByStatus,
    ] = await Promise.all([
      prisma.eventRegistration.count({ where: { eventId } }),
      prisma.eventRegistration.count({ where: { eventId, status: 'ATTENDED' } }),
      prisma.eventRegistration.count({ where: { eventId, status: 'CANCELLED' } }),
      prisma.eventRegistration.count({ where: { eventId, status: 'WAITLISTED' } }),
      prisma.eventRegistration.groupBy({
        by: ['registeredAt'],
        where: { eventId },
        _count: true,
        orderBy: { registeredAt: 'asc' },
      }),
      prisma.lead.groupBy({
        by: ['status'],
        where: { eventId },
        _count: true,
      }),
    ]);

    const conversionRate =
      totalRegistrations > 0 ? Math.round((attendedCount / totalRegistrations) * 100) : 0;

    // ── Attendee-quality signals ──────────────────────────────────────────────
    // Active registrants with their profile, plus check-in flag, for this event.
    const activeRegs = await prisma.eventRegistration.findMany({
      where: { eventId, status: { not: 'CANCELLED' } },
      select: {
        userId: true,
        checkedIn: true,
        user: { select: { profile: { select: { position: true, company: true } } } },
      },
    });

    // Seniority mix — classify each attendee's role into a coarse bucket.
    const seniority: Record<string, number> = {
      Founder: 0,
      Executive: 0,
      Manager: 0,
      'IC / Other': 0,
      Unknown: 0,
    };
    const companyCounts = new Map<string, number>();
    for (const r of activeRegs) {
      const pos = (r.user.profile?.position ?? '').toLowerCase();
      if (!pos) seniority.Unknown++;
      else if (/found|ceo|co-?founder|owner|partner/.test(pos)) seniority.Founder++;
      else if (/chief|c[teimop]o|vp|vice president|head of|director/.test(pos))
        seniority.Executive++;
      else if (/manager|lead|principal/.test(pos)) seniority.Manager++;
      else seniority['IC / Other']++;

      const company = r.user.profile?.company?.trim();
      if (company) companyCounts.set(company, (companyCounts.get(company) ?? 0) + 1);
    }
    const seniorityMix = Object.entries(seniority)
      .filter(([, v]) => v > 0)
      .map(([name, value]) => ({ name, value }));
    const topCompanies = [...companyCounts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);

    // Repeat vs first-time — attendees who've been to this organizer's *other*
    // events before (any non-cancelled registration).
    const attendeeIds = activeRegs.map((r) => r.userId);
    let repeatAttendees = 0;
    if (attendeeIds.length > 0) {
      const priorRegs = await prisma.eventRegistration.groupBy({
        by: ['userId'],
        where: {
          userId: { in: attendeeIds },
          status: { not: 'CANCELLED' },
          eventId: { not: eventId },
          event: { organizerId },
        },
      });
      repeatAttendees = priorRegs.length;
    }
    const firstTimeAttendees = attendeeIds.length - repeatAttendees;

    // Funnel: registered → checked-in → connected (made/received a connection at
    // this event).
    const checkedInCount = activeRegs.filter((r) => r.checkedIn).length;
    const connectionsAtEvent = await prisma.connection.findMany({
      where: { eventId, status: 'ACCEPTED' },
      select: { requesterId: true, receiverId: true },
    });
    const connectedUserIds = new Set<string>();
    for (const c of connectionsAtEvent) {
      connectedUserIds.add(c.requesterId);
      connectedUserIds.add(c.receiverId);
    }
    const connectedCount = attendeeIds.filter((id) => connectedUserIds.has(id)).length;

    return {
      event: {
        id: event.id,
        title: event.title,
        startDate: event.startDate,
        capacity: event.capacity,
      },
      registrations: {
        total: totalRegistrations,
        attended: attendedCount,
        cancelled: cancelledCount,
        waitlisted: waitlistedCount,
        active: totalRegistrations - cancelledCount,
        conversionRate,
        capacityUtilization: event.capacity > 0 ? Math.round((totalRegistrations / event.capacity) * 100) : 0,
      },
      quality: {
        seniorityMix,
        topCompanies,
        repeatAttendees,
        firstTimeAttendees,
      },
      funnel: {
        registered: activeRegs.length,
        checkedIn: checkedInCount,
        connected: connectedCount,
      },
      timeline: registrationsByDay,
      leads: leadsByStatus.reduce(
        (acc, item) => ({ ...acc, [item.status]: item._count }),
        {} as Record<string, number>
      ),
    };
  }

  async sendEventBlast(
    eventId: string,
    organizerId: string,
    subject: string,
    body: string,
    audience: 'all' | 'registered' | 'waitlist'
  ) {
    const event = await prisma.event.findFirst({
      where: { id: eventId, organizerId, deletedAt: null },
    });
    if (!event) throw new NotFoundError('Event');

    // "Registered" = the confirmed guest list — everyone holding an active spot
    // except the waitlist. This spans REGISTERED, ATTENDED (checked in) and
    // PENDING_APPROVAL, not just the literal REGISTERED status; otherwise a
    // checked-in / approval-pending attendee is invisible to the blast even
    // though the organizer sees them as a registered guest.
    const statusFilter: Record<string, unknown> =
      audience === 'registered'
        ? { status: { notIn: ['CANCELLED', 'WAITLISTED'] } }
        : audience === 'waitlist'
          ? { status: 'WAITLISTED' }
          : { status: { not: 'CANCELLED' } };

    const registrations = await prisma.eventRegistration.findMany({
      where: { eventId, ...statusFilter },
      include: {
        user: {
          select: {
            email: true,
            profile: { select: { firstName: true } },
          },
        },
      },
    });

    // Persist the blast BEFORE sending — real delivery outcomes (sent/failed)
    // are written back onto this row as each queued job actually resolves (see
    // recordBlastOutcome in email.queue.ts), so the count is never faked.
    const total = registrations.length;
    const blast = await prisma.eventBlast.create({
      data: {
        eventId,
        organizerId,
        subject,
        body,
        audience,
        total,
        status: total === 0 ? 'sent' : 'sending',
      },
    });

    // Enqueue one job per recipient with {{firstName}} substitution instead of
    // awaiting each send in-request. A large blast used to hold the HTTP request
    // open for minutes (sequential Resend calls × cross-region latency) and time
    // out at the proxy, leaving the blast half-sent. Now we hand every email to
    // the queue and return immediately; the worker delivers with retries and
    // updates `blast`'s sent/failed counters as jobs actually complete.
    // ponytail: with Redis, Bull throttles delivery (single-concurrency worker);
    // without Redis the queue processes inline-async and unthrottled — provision
    // Redis in production (see BULL_REDIS_URL) so large blasts pace themselves.
    for (const r of registrations) {
      const firstName = r.user.profile?.firstName ?? '';
      // Escape AFTER substitution: the typed body and the profile name are both
      // untrusted. The composer is a plain <textarea>, so treating the body as
      // text (not HTML) loses nothing and closes the phishing-HTML vector.
      const personalizedBody = plainTextToEmailHtml(
        body.replace(/\{\{\s*firstName\s*\}\}/g, firstName)
      );
      addEmailJob('eventBlast', {
        to: r.user.email,
        name: firstName,
        subject,
        bodyHtml: personalizedBody,
        blastId: blast.id,
      }).catch((err) =>
        logger.warn('Failed to enqueue blast email', { eventId, to: r.user.email, err })
      );
    }

    return { blastId: blast.id, total, recipients: registrations.map((r) => r.user.email) };
  }

  /** Past blasts for an event, newest first — powers the Blasts tab history. */
  async listEventBlasts(eventId: string, organizerId: string) {
    await this.assertEventOwner(eventId, organizerId);
    return prisma.eventBlast.findMany({
      where: { eventId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  // ── Coupons ─────────────────────────────────────────────────────────────

  async createCoupon(
    eventId: string,
    organizerId: string,
    dto: { code: string; discountPct: number; maxUses?: number; expiresAt?: Date }
  ) {
    await this.assertEventOwner(eventId, organizerId);
    if (!dto.code?.trim()) throw new BadRequestError('Coupon code is required');
    if (dto.discountPct < 1 || dto.discountPct > 100)
      throw new BadRequestError('Discount must be 1–100%');
    return prisma.coupon.create({
      data: {
        eventId,
        code: dto.code.trim().toUpperCase(),
        discountPct: dto.discountPct,
        maxUses: dto.maxUses ?? null,
        expiresAt: dto.expiresAt ?? null,
      },
    });
  }

  async listCoupons(eventId: string, organizerId: string) {
    await this.assertEventOwner(eventId, organizerId);
    return prisma.coupon.findMany({ where: { eventId }, orderBy: { createdAt: 'desc' } });
  }

  async deleteCoupon(eventId: string, organizerId: string, couponId: string) {
    await this.assertEventOwner(eventId, organizerId);
    // Scoped to the event. Like before, deleting a coupon that's already gone is not an error.
    await prisma.coupon.deleteMany({ where: { id: couponId, eventId } });
  }

  /**
   * Send a bulk email to a specific list of user IDs that have attended at
   * least one of this organizer's events. Guards against emailing users the
   * organizer has no relationship with.
   */
  async sendAttendeeBlast(organizerId: string, userIds: string[], subject: string, body: string) {
    // Only target users who have registered for at least one of this organizer's events.
    const eligible = await prisma.eventRegistration.findMany({
      where: {
        event: { organizerId },
        userId: { in: userIds },
        status: { not: 'CANCELLED' },
      },
      distinct: ['userId'],
      select: {
        userId: true,
        user: {
          select: {
            email: true,
            profile: { select: { firstName: true } },
          },
        },
      },
    });

    // Persist first, same real-delivery-tracking pattern as sendEventBlast.
    // Attendee blasts aren't tied to one event, so eventId is null on this row.
    const total = eligible.length;
    const blast = await prisma.eventBlast.create({
      data: {
        eventId: null,
        organizerId,
        subject,
        body,
        audience: 'attendees',
        total,
        status: total === 0 ? 'sent' : 'sending',
      },
    });

    // Enqueue rather than await each send in-request — see sendEventBlast above
    // for the full rationale (request-timeout on large lists, background retry).
    for (const r of eligible) {
      const firstName = r.user.profile?.firstName ?? '';
      // Same trust boundary as sendEventBlast: typed text in, safe HTML out.
      const personalizedBody = plainTextToEmailHtml(
        body.replace(/\{\{\s*firstName\s*\}\}/g, firstName)
      );
      addEmailJob('eventBlast', {
        to: r.user.email,
        name: firstName,
        subject,
        bodyHtml: personalizedBody,
        blastId: blast.id,
      }).catch((err) =>
        logger.warn('Failed to enqueue attendee blast email', { to: r.user.email, err })
      );
    }
    return { blastId: blast.id, total, recipients: eligible.map((r) => r.user.email) };
  }

  async checkInAttendee(eventId: string, organizerId: string, userId: string) {
    const event = await prisma.event.findFirst({
      where: { id: eventId, organizerId, deletedAt: null },
    });
    if (!event) throw new NotFoundError('Event');

    const registration = await prisma.eventRegistration.findUnique({
      where: { eventId_userId: { eventId, userId } },
    });

    if (!registration) throw new NotFoundError('Registration');
    if (registration.status === 'CANCELLED') {
      throw new BadRequestError('Cannot check in a cancelled registration');
    }
    if (registration.checkedIn) {
      throw new BadRequestError('Attendee is already checked in');
    }

    const updated = await prisma.eventRegistration.update({
      where: { id: registration.id },
      data: {
        checkedIn: true,
        checkedInAt: new Date(),
        status: 'ATTENDED',
      },
      include: {
        user: {
          include: {
            profile: { select: { firstName: true, lastName: true, avatar: true, company: true } },
          },
        },
      },
    });

    return updated;
  }

  /**
   * Assign an event-scoped role (VIP / SPEAKER / STAFF / SPONSOR / ATTENDEE)
   * to a registered attendee. Only the event organizer (or admin) may call.
   */
  // ─── Phase 5.10 — Speakers + agenda CRUD ──────────────────────────────────

  /**
   * True when the user is the event organizer OR a co-organizer.
   * Used by every organizer-only endpoint that should also accept co-hosts.
   */
  async isEventManager(userId: string, eventId: string): Promise<boolean> {
    const ev = await prisma.event.findFirst({
      where: {
        id: eventId,
        deletedAt: null,
        OR: [{ organizerId: userId }, { coorganizers: { some: { userId } } }],
      },
      select: { id: true },
    });
    return !!ev;
  }

  private async assertEventOwner(eventId: string, organizerId: string) {
    const ok = await this.isEventManager(organizerId, eventId);
    if (!ok) throw new NotFoundError('Event');
  }

  // ─── Phase 5.11 — Co-organizers ───────────────────────────────────────────

  async listCoorganizers(eventId: string, callerId: string) {
    await this.assertEventOwner(eventId, callerId);
    return prisma.eventCoorganizer.findMany({
      where: { eventId },
      include: {
        user: {
          include: { profile: { select: { firstName: true, lastName: true, avatar: true } } },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async addCoorganizer(eventId: string, callerId: string, dto: { email: string; role?: string }) {
    // Only the primary organizer can add co-hosts (not other co-hosts).
    const event = await prisma.event.findFirst({
      where: { id: eventId, organizerId: callerId, deletedAt: null },
      select: { id: true, organizerId: true },
    });
    if (!event) {
      throw new ForbiddenError('Only the primary organizer can add co-hosts');
    }

    const target = await prisma.user.findUnique({
      where: { email: dto.email.toLowerCase().trim() },
      select: { id: true },
    });
    if (!target) throw new NotFoundError('User with that email');
    if (target.id === event.organizerId) {
      throw new BadRequestError('That user is already the primary organizer');
    }

    const created = await prisma.eventCoorganizer.upsert({
      where: { eventId_userId: { eventId, userId: target.id } },
      create: { eventId, userId: target.id, role: dto.role ?? 'COHOST' },
      update: { role: dto.role ?? 'COHOST' },
    });

    const { default: notificationsService } =
      await import('@modules/notifications/notifications.service');
    notificationsService
      .createNotification(
        target.id,
        'SYSTEM',
        'You were added as a co-host',
        'You can now manage this event alongside the organizer.',
        { eventId }
      )
      .catch(() => {});

    return created;
  }

  async removeCoorganizer(eventId: string, callerId: string, userId: string): Promise<void> {
    const event = await prisma.event.findFirst({
      where: { id: eventId, organizerId: callerId, deletedAt: null },
      select: { id: true },
    });
    if (!event) {
      throw new ForbiddenError('Only the primary organizer can remove co-hosts');
    }
    await prisma.eventCoorganizer
      .delete({ where: { eventId_userId: { eventId, userId } } })
      .catch(() => {});
  }

  async createSpeaker(eventId: string, organizerId: string, dto: CreateSpeakerDto) {
    await this.assertEventOwner(eventId, organizerId);
    if (!dto.name?.trim()) throw new BadRequestError('Name is required');
    return prisma.eventSpeaker.create({
      data: {
        eventId,
        name: dto.name.trim(),
        title: dto.title ?? null,
        company: dto.company ?? null,
        bio: dto.bio ?? null,
        avatar: dto.avatar ?? null,
        position: dto.position ?? 0,
      },
    });
  }

  async deleteSpeaker(eventId: string, organizerId: string, speakerId: string): Promise<void> {
    await this.assertEventOwner(eventId, organizerId);
    const { count } = await prisma.eventSpeaker.deleteMany({ where: { id: speakerId, eventId } });
    if (count === 0) throw new NotFoundError('Speaker');
  }

  async createAgendaItem(eventId: string, organizerId: string, dto: CreateAgendaItemDto) {
    await this.assertEventOwner(eventId, organizerId);
    if (!dto.title?.trim()) throw new BadRequestError('Title is required');
    if (!dto.startsAt) throw new BadRequestError('Start time is required');
    return prisma.eventAgendaItem.create({
      data: {
        eventId,
        title: dto.title.trim(),
        description: dto.description ?? null,
        startsAt: new Date(dto.startsAt),
        endsAt: dto.endsAt ? new Date(dto.endsAt) : null,
        speakerId: dto.speakerId ?? null,
      },
    });
  }

  async deleteAgendaItem(eventId: string, organizerId: string, itemId: string): Promise<void> {
    await this.assertEventOwner(eventId, organizerId);
    const { count } = await prisma.eventAgendaItem.deleteMany({ where: { id: itemId, eventId } });
    if (count === 0) throw new NotFoundError('Agenda item');
  }

  /** Custom registration question CRUD — organizer-only. */
  async createQuestion(
    eventId: string,
    organizerId: string,
    dto: {
      prompt: string;
      type?: string;
      options?: string[];
      required?: boolean;
      position?: number;
    }
  ) {
    const event = await prisma.event.findFirst({
      where: { id: eventId, organizerId, deletedAt: null },
      select: { id: true },
    });
    if (!event) throw new NotFoundError('Event');
    if (!dto.prompt?.trim()) throw new BadRequestError('Prompt is required');

    return prisma.eventQuestion.create({
      data: {
        eventId,
        prompt: dto.prompt.trim(),
        type: dto.type ?? 'TEXT',
        options: dto.options ?? undefined,
        required: dto.required ?? false,
        position: dto.position ?? 0,
      },
    });
  }

  async updateQuestion(
    eventId: string,
    organizerId: string,
    questionId: string,
    dto: {
      prompt?: string;
      type?: string;
      options?: string[];
      required?: boolean;
      position?: number;
    }
  ) {
    const event = await prisma.event.findFirst({
      where: { id: eventId, organizerId, deletedAt: null },
      select: { id: true },
    });
    if (!event) throw new NotFoundError('Event');

    const question = await prisma.eventQuestion.findFirst({
      where: { id: questionId, eventId },
      select: { id: true },
    });
    if (!question) throw new NotFoundError('Question');

    return prisma.eventQuestion.update({
      where: { id: question.id },
      data: {
        prompt: dto.prompt?.trim(),
        type: dto.type,
        options: dto.options ?? undefined,
        required: dto.required,
        position: dto.position,
      },
    });
  }

  async deleteQuestion(eventId: string, organizerId: string, questionId: string): Promise<void> {
    const event = await prisma.event.findFirst({
      where: { id: eventId, organizerId, deletedAt: null },
      select: { id: true },
    });
    if (!event) throw new NotFoundError('Event');
    const { count } = await prisma.eventQuestion.deleteMany({ where: { id: questionId, eventId } });
    if (count === 0) throw new NotFoundError('Question');
  }

  /**
   * Approve / deny a registration that was created in PENDING_APPROVAL state
   * for a curated event. Organizer-only.
   */
  async actionPendingRegistration(
    eventId: string,
    organizerId: string,
    registrationId: string,
    action: 'APPROVE' | 'DENY'
  ) {
    const event = await prisma.event.findFirst({
      where: { id: eventId, organizerId, deletedAt: null },
      select: { id: true, title: true, ticketPrice: true, ticketTypes: true },
    });
    if (!event) throw new NotFoundError('Event');

    const reg = await prisma.eventRegistration.findUnique({
      where: { id: registrationId },
      select: { id: true, eventId: true, userId: true, status: true, paymentStatus: true },
    });
    if (!reg || reg.eventId !== eventId) throw new NotFoundError('Registration');
    if (reg.status !== 'PENDING_APPROVAL' || reg.paymentStatus !== null) {
      throw new BadRequestError('Only pending registrations can be approved or denied');
    }

    const { paymentsConfigured } = await import('@modules/payments/payments.service');
    const { hasFreeOption } = await import('@utils/ticketPricing');
    const requiresPaymentAfterApproval =
      action === 'APPROVE' && paymentsConfigured() && !hasFreeOption(event);

    const updated = await prisma.eventRegistration.update({
      where: { id: reg.id },
      data: requiresPaymentAfterApproval
        ? { status: 'PENDING_APPROVAL', paymentStatus: 'CREATED' }
        : { status: action === 'APPROVE' ? 'REGISTERED' : 'CANCELLED' },
    });

    // On approval of a paid event, keep status PENDING_APPROVAL with
    // paymentStatus=CREATED and ask the attendee to pay. Ticket/QR is issued
    // only after Razorpay payment succeeds (finalizePaidRegistration).
    const { default: eventsService } = await import('@modules/events/events.service');
    if (action === 'APPROVE') {
      if (requiresPaymentAfterApproval) {
        eventsService.sendApprovalPaymentEmail(reg.id).catch((err) =>
          logger.error('sendApprovalPaymentEmail failed after approval', {
            registrationId: reg.id,
            err,
          })
        );
      } else {
        eventsService.onRegistrationApproved(reg.id).catch((err) =>
          logger.error('onRegistrationApproved failed after approval', {
            registrationId: reg.id,
            err,
          })
        );
      }
    } else {
      eventsService.onRegistrationRejected(reg.id).catch((err) =>
        logger.error('onRegistrationRejected failed after denial', {
          registrationId: reg.id,
          err,
        })
      );
    }

    // Best-effort notification — let the requester know.
    const { default: notificationsService } =
      await import('@modules/notifications/notifications.service');
    notificationsService
      .createNotification(
        reg.userId,
        action === 'APPROVE' ? 'REGISTRATION_APPROVED' : 'SYSTEM',
        action === 'APPROVE'
          ? requiresPaymentAfterApproval
            ? `Approved! Complete payment for ${event.title}`
            : `You're in! ${event.title} approved your request`
          : `Your request for ${event.title} was declined`,
        action === 'APPROVE'
          ? requiresPaymentAfterApproval
            ? 'The organizer approved your request. Pay now to confirm your spot and get your ticket.'
            : 'See you there — your QR ticket is on its way by email.'
          : 'Reach out to the organizer if you have questions.',
        { eventId }
      )
      .catch((err) =>
        logger.warn('Failed to send approval notification', { userId: reg.userId, err })
      );

    return updated;
  }

  /**
   * Organizer-initiated refund: cancels the attendee's registration on their
   * behalf, which refunds any paid ticket, frees the seat (waitlist promote),
   * and emails the attendee. Manager-only (organizer or co-host).
   */
  async refundAttendee(eventId: string, attendeeUserId: string, callerId: string) {
    await this.assertEventOwner(eventId, callerId);
    const { default: eventsService } = await import('@modules/events/events.service');
    await eventsService.cancelRegistration(eventId, attendeeUserId);
    return { refunded: true };
  }

  async listPendingRegistrations(eventId: string, organizerId: string) {
    const event = await prisma.event.findFirst({
      where: { id: eventId, organizerId, deletedAt: null },
      select: { id: true },
    });
    if (!event) throw new NotFoundError('Event');

    return prisma.eventRegistration.findMany({
      where: { eventId, status: 'PENDING_APPROVAL', paymentStatus: null },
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
          },
        },
        answers: {
          include: { question: { select: { prompt: true, type: true } } },
        },
      },
      orderBy: { registeredAt: 'asc' },
    });
  }

  async setEventRole(
    eventId: string,
    organizerId: string,
    targetUserId: string,
    role: 'ATTENDEE' | 'VIP' | 'SPEAKER' | 'STAFF' | 'SPONSOR'
  ) {
    const event = await prisma.event.findFirst({
      where: { id: eventId, organizerId, deletedAt: null },
      select: { id: true },
    });
    if (!event) throw new NotFoundError('Event');

    const reg = await prisma.eventRegistration.findUnique({
      where: { eventId_userId: { eventId, userId: targetUserId } },
    });
    if (!reg) throw new NotFoundError('Registration');

    return prisma.eventRegistration.update({
      where: { id: reg.id },
      data: { eventRole: role },
    });
  }

  /**
   * Networking analytics for the organizer's InsightsTab — purely SQL
   * aggregations over Connection + EventTap + EventRegistration. Cached at
   * the React Query level on the client.
   */
  async getNetworkingAnalytics(eventId: string, organizerId: string) {
    const event = await prisma.event.findFirst({
      where: { id: eventId, organizerId, deletedAt: null },
      select: { id: true, title: true },
    });
    if (!event) throw new NotFoundError('Event');

    const [connectionCount, tapCount, registrations, connectionRows] = await Promise.all([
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

    // Per-user connection count for top-connectors leaderboard.
    const tally = new Map<string, number>();
    for (const c of connectionRows) {
      tally.set(c.requesterId, (tally.get(c.requesterId) ?? 0) + 1);
      tally.set(c.receiverId, (tally.get(c.receiverId) ?? 0) + 1);
    }
    const topUserIds = Array.from(tally.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([id]) => id);

    const topUsers =
      topUserIds.length === 0
        ? []
        : await prisma.user.findMany({
            where: { id: { in: topUserIds } },
            include: {
              profile: {
                select: { firstName: true, lastName: true, avatar: true, position: true },
              },
            },
          });
    const topConnectors = topUserIds.map((id) => {
      const u = topUsers.find((x) => x.id === id);
      return {
        userId: id,
        connections: tally.get(id) ?? 0,
        firstName: u?.profile?.firstName ?? null,
        lastName: u?.profile?.lastName ?? null,
        avatar: u?.profile?.avatar ?? null,
        position: u?.profile?.position ?? null,
      };
    });

    // Networking funnel: registered → checkedIn → made≥1 → made≥3
    const totalRegistered = registrations.length;
    const totalCheckedIn = registrations.filter((r) => r.checkedIn).length;
    const madeAtLeast = (n: number) =>
      registrations.filter((r) => (tally.get(r.userId) ?? 0) >= n).length;

    return {
      event,
      connections: connectionCount,
      taps: tapCount,
      scanToConnectionRate: tapCount === 0 ? null : connectionCount / tapCount,
      funnel: {
        registered: totalRegistered,
        checkedIn: totalCheckedIn,
        madeOneConnection: madeAtLeast(1),
        madeThreeConnections: madeAtLeast(3),
      },
      topConnectors,
    };
  }

  /**
   * Organizer-facing "curated intros" — ranks the best attendee PAIRS to
   * introduce, by mutual skill/interest overlap + complementary looking-for.
   * Same scoring model as attendee suggestions, made symmetric. O(n²) over
   * attendees (capped) — fine for realistic event sizes.
   */
  async getEventMatchmaking(eventId: string, organizerId: string, limit = 20) {
    const event = await prisma.event.findFirst({
      where: { id: eventId, organizerId, deletedAt: null },
      select: { id: true },
    });
    if (!event) throw new NotFoundError('Event');

    const [regs, connectionRows] = await Promise.all([
      prisma.eventRegistration.findMany({
        where: { eventId, status: { not: 'CANCELLED' } },
        select: {
          userId: true,
          user: {
            select: {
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
            },
          },
        },
        take: 150,
      }),
      prisma.connection.findMany({
        where: { eventId },
        select: { requesterId: true, receiverId: true },
      }),
    ]);

    // Pairs already connected at this event — surfaced but de-prioritized.
    const connected = new Set(
      connectionRows.map((c) => [c.requesterId, c.receiverId].sort().join(':'))
    );

    const inter = (a: string[], b: string[]) => a.filter((x) => b.includes(x));
    const attendees = regs
      .map((r) => ({
        userId: r.userId,
        profile: r.user.profile,
        skills: r.user.profile?.skills ?? [],
        interests: r.user.profile?.interests ?? [],
        lookingFor: r.user.profile?.lookingFor ?? [],
      }))
      .filter((a) => a.profile);

    type Pair = {
      score: number;
      reasons: string[];
      a: (typeof attendees)[number];
      b: (typeof attendees)[number];
      alreadyConnected: boolean;
    };
    const pairs: Pair[] = [];
    for (let i = 0; i < attendees.length; i++) {
      for (let j = i + 1; j < attendees.length; j++) {
        const A = attendees[i];
        const B = attendees[j];
        const sharedSkills = inter(A.skills, B.skills);
        const sharedInterests = inter(A.interests, B.interests);
        const aWantsB = inter(A.lookingFor, B.skills);
        const bWantsA = inter(B.lookingFor, A.skills);
        const score =
          2 * sharedSkills.length +
          1.5 * sharedInterests.length +
          3 * (aWantsB.length + bWantsA.length);
        if (score <= 0) continue;
        const reasons = [
          ...new Set([...aWantsB, ...bWantsA, ...sharedSkills, ...sharedInterests]),
        ].slice(0, 4);
        pairs.push({
          score,
          reasons,
          a: A,
          b: B,
          alreadyConnected: connected.has([A.userId, B.userId].sort().join(':')),
        });
      }
    }

    const ranked = pairs
      .sort((x, y) => Number(x.alreadyConnected) - Number(y.alreadyConnected) || y.score - x.score)
      .slice(0, limit)
      .map((p) => ({
        score: Math.round(p.score * 10) / 10,
        reasons: p.reasons,
        alreadyConnected: p.alreadyConnected,
        a: { userId: p.a.userId, ...p.a.profile },
        b: { userId: p.b.userId, ...p.b.profile },
      }));

    return { attendeeCount: attendees.length, pairs: ranked };
  }

  /**
   * Parse a CSV attendee list and either dry-run preview it or commit the
   * import. Each row may create a User stub (password=null, isEmailVerified=
   * false) on first import — they claim the account via magic link in a later
   * phase. Existing users + existing registrations are deduped.
   */
  async importAttendeesCsv(
    eventId: string,
    organizerId: string,
    fileBuffer: Buffer,
    options: { dryRun: boolean }
  ) {
    const event = await prisma.event.findFirst({
      where: { id: eventId, organizerId, deletedAt: null },
      select: { id: true, title: true, capacity: true },
    });
    if (!event) throw new NotFoundError('Event');

    const text = fileBuffer.toString('utf-8');
    const parsed = parseAttendeeCsv(text);

    if (parsed.valid.length === 0 && parsed.invalid.length === 0) {
      throw new BadRequestError('CSV is empty');
    }

    const emails = parsed.valid.map((r) => r.email);
    const [existingUsers, existingRegistrations] = await Promise.all([
      prisma.user.findMany({
        where: { email: { in: emails } },
        select: { id: true, email: true },
      }),
      prisma.eventRegistration.findMany({
        where: {
          eventId,
          user: { email: { in: emails } },
        },
        select: { user: { select: { email: true } } },
      }),
    ]);
    const existingEmailSet = new Set(existingUsers.map((u) => u.email.toLowerCase()));
    const alreadyRegisteredEmails = new Set(
      existingRegistrations.map((r) => r.user.email.toLowerCase())
    );

    const willCreateUsers = parsed.valid.filter((r) => !existingEmailSet.has(r.email)).length;
    const willCreateRegistrations = parsed.valid.filter(
      (r) => !alreadyRegisteredEmails.has(r.email)
    ).length;
    const duplicates = parsed.valid
      .filter((r) => alreadyRegisteredEmails.has(r.email))
      .map((r) => r.email);

    const summary = {
      totalRows: parsed.valid.length + parsed.invalid.length,
      validRows: parsed.valid.length,
      invalidRows: parsed.invalid.length,
      duplicateCount: duplicates.length,
      willCreateUsers,
      willCreateRegistrations,
    };

    if (options.dryRun) {
      return {
        dryRun: true,
        summary,
        valid: parsed.valid,
        invalid: parsed.invalid,
        duplicates,
      };
    }

    let createdUsers = 0;
    let createdRegs = 0;
    let invitesSent = 0;

    for (const row of parsed.valid) {
      if (alreadyRegisteredEmails.has(row.email)) continue;

      // Find-or-create user (no password — claim via magic link).
      let userId = existingUsers.find((u) => u.email.toLowerCase() === row.email)?.id;
      let isNewStub = false;
      if (!userId) {
        const created = await prisma.user.create({
          data: {
            email: row.email,
            password: null,
            authProvider: 'invite',
            isEmailVerified: false,
            profile:
              row.firstName || row.lastName || row.company
                ? {
                    create: {
                      firstName: row.firstName ?? '',
                      lastName: row.lastName ?? '',
                      company: row.company ?? null,
                    },
                  }
                : undefined,
          },
          select: { id: true },
        });
        userId = created.id;
        createdUsers++;
        isNewStub = true;
      }

      await prisma.eventRegistration.upsert({
        where: { eventId_userId: { eventId, userId } },
        create: {
          eventId,
          userId,
          status: 'REGISTERED',
          eventRole: row.eventRole ?? 'ATTENDEE',
        },
        update: { eventRole: row.eventRole ?? undefined },
      });
      createdRegs++;

      // For new stubs, mint a claim token + email a magic link. For existing
      // users, just email an event-invite (they already have credentials).
      if (isNewStub) {
        const claimUrl = await authService.generateClaimToken(userId).catch(() => null);
        if (claimUrl) {
          const displayName = [row.firstName, row.lastName].filter(Boolean).join(' ');
          sendEmail(
            row.email,
            `You're invited to ${event.title} — TapByWisein`,
            inviteClaimEmail(displayName, claimUrl, event.title)
          )
            .then(() => {
              invitesSent++;
            })
            .catch(() => {});
        }
      } else {
        sendEmail(
          row.email,
          `You're registered for ${event.title} — TapByWisein`,
          `<p>You've been registered for <strong>${event.title}</strong>.</p>` +
            `<p>Sign in to view your ticket.</p>`
        )
          .then(() => {
            invitesSent++;
          })
          .catch(() => {});
      }
    }

    return {
      dryRun: false,
      summary: {
        ...summary,
        createdUsers,
        createdRegistrations: createdRegs,
        invitesSent,
      },
      duplicates,
      invalid: parsed.invalid,
    };
  }

  async getEventGuests(
    eventId: string,
    organizerId: string,
    page?: number,
    limit?: number,
    search?: string,
    status?: string,
    sortBy?: string
  ) {
    const event = await prisma.event.findFirst({
      where: { id: eventId, organizerId, deletedAt: null },
    });
    if (!event) throw new NotFoundError('Event');

    const pagination = parsePaginationQuery({ page, limit });

    const where: Record<string, unknown> = { eventId };
    if (status) where.status = status;
    if (search) {
      where.user = {
        OR: [
          { email: { contains: search, mode: 'insensitive' } },
          {
            profile: {
              OR: [
                { firstName: { contains: search, mode: 'insensitive' } },
                { lastName: { contains: search, mode: 'insensitive' } },
                { company: { contains: search, mode: 'insensitive' } },
              ],
            },
          },
        ],
      };
    }

    const orderBy =
      sortBy === 'name'
        ? [
            { user: { profile: { firstName: 'asc' as const } } },
            { user: { profile: { lastName: 'asc' as const } } },
            { user: { email: 'asc' as const } },
          ]
        : sortBy === 'status'
          ? [{ status: 'asc' as const }, { registeredAt: 'desc' as const }]
          : { registeredAt: 'desc' as const };

    const [registrations, total, summaryTotal, checkedInCount, waitlistedCount, activeCount] =
      await Promise.all([
        prisma.eventRegistration.findMany({
          where,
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
                  },
                },
              },
            },
          },
          skip: pagination.skip,
          take: pagination.limit,
          orderBy,
        }),
        prisma.eventRegistration.count({ where }),
        prisma.eventRegistration.count({ where: { eventId } }),
        prisma.eventRegistration.count({ where: { eventId, checkedIn: true } }),
        prisma.eventRegistration.count({ where: { eventId, status: 'WAITLISTED' } }),
        prisma.eventRegistration.count({ where: { eventId, status: { not: 'CANCELLED' } } }),
      ]);

    return {
      guests: registrations.map((r) => ({
        id: r.id,
        userId: r.userId,
        status: r.status,
        eventRole: r.eventRole,
        checkedIn: r.checkedIn,
        checkedInAt: r.checkedInAt,
        registeredAt: r.registeredAt,
        amountPaid: r.amountPaid,
        paymentStatus: r.paymentStatus,
        ticketTierName: r.ticketTierName,
        email: r.user.email,
        profile: r.user.profile,
      })),
      pagination: buildPaginationMeta(total, pagination.page, pagination.limit),
      summary: {
        total: summaryTotal,
        checkedIn: checkedInCount,
        waitlisted: waitlistedCount,
        active: activeCount,
      },
      event: { id: event.id, title: event.title, capacity: event.capacity },
    };
  }

  async duplicateEvent(sourceEventId: string, callerId: string) {
    const source = await prisma.event.findFirst({
      where: { id: sourceEventId, deletedAt: null },
      include: {
        speakers: { orderBy: { position: 'asc' } },
        agendaItems: { orderBy: { startsAt: 'asc' } },
        questions: { orderBy: { position: 'asc' } },
      },
    });
    if (!source) throw new NotFoundError('Event');
    if (source.organizerId !== callerId) {
      const ok = await this.isEventManager(callerId, sourceEventId);
      if (!ok) throw new ForbiddenError('You cannot duplicate this event');
    }

    const sevenDays = 7 * 24 * 60 * 60 * 1000;
    const newStart = new Date(source.startDate.getTime() + sevenDays);
    const newEnd = new Date(source.endDate.getTime() + sevenDays);
    const baseSlug = `${source.slug ?? 'event'}-copy-${Date.now().toString(36)}`;

    const cloned = await prisma.$transaction(async (tx) => {
      const newEvent = await tx.event.create({
        data: {
          organizerId: source.organizerId,
          organizerName: source.organizerName,
          organizerCompany: source.organizerCompany,
          title: `${source.title} (Copy)`,
          description: source.description,
          startDate: newStart,
          endDate: newEnd,
          locationType: source.locationType,
          address: source.address,
          city: source.city,
          state: source.state,
          country: source.country,
          pincode: source.pincode,
          meetingUrl: source.meetingUrl,
          latitude: source.latitude,
          longitude: source.longitude,
          placeId: source.placeId,
          capacity: source.capacity,
          ticketPrice: source.ticketPrice,
          coverImage: source.coverImage,
          tags: source.tags,
          status: 'DRAFT',
          category: source.category,
          theme: source.theme,
          slug: baseSlug,
          requiresApproval: source.requiresApproval,
          waitlistEnabled: source.waitlistEnabled,
          visibility: source.visibility,
          timezone: source.timezone,
          registrationDeadline: source.registrationDeadline,
          communityId: source.communityId,
          ticketTypes: source.ticketTypes ?? undefined,
          emailTemplates: source.emailTemplates ?? undefined,
        },
      });

      const speakerIdMap = new Map<string, string>();
      for (const sp of source.speakers) {
        const created = await tx.eventSpeaker.create({
          data: {
            eventId: newEvent.id,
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

      for (const item of source.agendaItems) {
        const offset = item.startsAt.getTime() - source.startDate.getTime();
        const newStartsAt = new Date(newStart.getTime() + offset);
        const newEndsAt = item.endsAt
          ? new Date(newStart.getTime() + (item.endsAt.getTime() - source.startDate.getTime()))
          : null;
        await tx.eventAgendaItem.create({
          data: {
            eventId: newEvent.id,
            startsAt: newStartsAt,
            endsAt: newEndsAt,
            title: item.title,
            description: item.description,
            speakerId: item.speakerId ? (speakerIdMap.get(item.speakerId) ?? null) : null,
          },
        });
      }

      for (const q of source.questions) {
        await tx.eventQuestion.create({
          data: {
            eventId: newEvent.id,
            prompt: q.prompt,
            type: q.type,
            options: q.options ?? undefined,
            required: q.required,
            position: q.position,
          },
        });
      }

      return newEvent;
    });

    return cloned;
  }

  async exportAttendeesCsv(eventId: string, callerId: string): Promise<string> {
    const event = await prisma.event.findFirst({
      where: { id: eventId, deletedAt: null },
    });
    if (!event) throw new NotFoundError('Event');
    if (event.organizerId !== callerId) {
      const ok = await this.isEventManager(callerId, eventId);
      if (!ok) throw new ForbiddenError('You cannot export attendees for this event');
    }
    await assertEntitled(event.organizerId, 'contactExport');

    const registrations = await prisma.eventRegistration.findMany({
      where: { eventId, status: { not: 'CANCELLED' } },
      include: {
        user: {
          include: {
            profile: {
              select: {
                firstName: true,
                lastName: true,
                company: true,
                position: true,
                phone: true,
              },
            },
          },
        },
      },
      orderBy: { registeredAt: 'asc' },
    });

    const escape = (v: unknown): string => {
      const s = v == null ? '' : String(v);
      if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
      return s;
    };

    const headers = [
      'First Name',
      'Last Name',
      'Email',
      'Phone',
      'Company',
      'Position',
      'Status',
      'Event Role',
      'Checked In',
      'Checked In At',
      'Registered At',
    ];

    const rows = registrations.map((r) =>
      [
        escape(r.user.profile?.firstName),
        escape(r.user.profile?.lastName),
        escape(r.user.email),
        escape(r.user.profile?.phone),
        escape(r.user.profile?.company),
        escape(r.user.profile?.position),
        escape(r.status),
        escape(r.eventRole),
        escape(r.checkedIn ? 'Yes' : 'No'),
        escape(r.checkedInAt ? r.checkedInAt.toISOString() : ''),
        escape(r.registeredAt.toISOString()),
      ].join(',')
    );

    return [headers.join(','), ...rows].join('\r\n');
  }
}

export default new OrganizerService();
