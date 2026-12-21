import cron from 'node-cron';
import crypto from 'crypto';
import prisma from '@config/database';
import redis from '@config/redis';
import { REDIS_KEYS, TOKEN_TTL } from '@config/constants';
import { env } from '@config/env';
import { sendEmail, eventRecapEmail } from '@utils/email';
import { addEmailJob } from '@jobs/email.queue';
import { resolveEventEmailContent } from '@utils/eventEmailTemplates';
import notificationsService from '@modules/notifications/notifications.service';
import logger from '@utils/logger';

function getLocalDateParts(date: Date, timeZone?: string | null): { dateKey: string; hour: number } {
  const tz = timeZone || 'Asia/Kolkata';
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    return {
      dateKey: `${get('year')}-${get('month')}-${get('day')}`,
      hour: Number.parseInt(get('hour'), 10) || 0,
    };
  } catch {
    return {
      dateKey: date.toISOString().slice(0, 10),
      hour: date.getUTCHours(),
    };
  }
}

type ReminderWindowConfig = {
  templateKey: 'reminder3Days' | 'reminder1Day' | 'reminder12Hours';
  sentField: 'reminder3dSentAt' | 'reminder1dSentAt' | 'reminder12hSentAt';
  minHoursAhead: number;
  maxHoursAhead: number;
  timeframeLabel: string;
};

const REMINDER_WINDOWS: ReminderWindowConfig[] = [
  {
    templateKey: 'reminder3Days',
    sentField: 'reminder3dSentAt',
    minHoursAhead: 48,
    maxHoursAhead: 73,
    timeframeLabel: 'in 3 days',
  },
  {
    templateKey: 'reminder1Day',
    sentField: 'reminder1dSentAt',
    minHoursAhead: 13,
    maxHoursAhead: 25,
    timeframeLabel: 'tomorrow',
  },
  {
    templateKey: 'reminder12Hours',
    sentField: 'reminder12hSentAt',
    minHoursAhead: 0,
    maxHoursAhead: 13,
    timeframeLabel: 'in 12 hours',
  },
];

export async function processScheduledEventNotifications(now: Date = new Date()): Promise<void> {
  // 1. Timed reminders: 3 days, 1 day, and 12 hours before startDate
  for (const win of REMINDER_WINDOWS) {
    const windowStart = new Date(now.getTime() + win.minHoursAhead * 3600_000);
    const windowEnd = new Date(now.getTime() + win.maxHoursAhead * 3600_000);

    const events = await prisma.event.findMany({
      where: {
        status: 'PUBLISHED',
        deletedAt: null,
        startDate: {
          gt: windowStart,
          lte: windowEnd,
        },
      },
      include: {
        organizer: {
          select: {
            id: true,
            profile: { select: { firstName: true, lastName: true, company: true } },
          },
        },
        registrations: {
          where: {
            status: 'REGISTERED',
            [win.sentField]: null,
          },
          include: {
            user: {
              include: { profile: true },
            },
          },
        },
      },
    });

    for (const event of events) {
      for (const registration of event.registrations) {
        // Atomic claim so concurrent worker replicas never double-send.
        const claimed = await prisma.eventRegistration.updateMany({
          where: { id: registration.id, [win.sentField]: null },
          data: { [win.sentField]: now },
        });
        if (claimed.count === 0) continue;

        const name = registration.user.profile?.firstName?.trim() || registration.user.email;
        const resolved = resolveEventEmailContent(event, name, win.templateKey);
        if (!resolved.enabled) continue;

        addEmailJob('eventReminder', {
          to: registration.user.email,
          name,
          eventTitle: event.title,
          eventDate: resolved.eventDate,
          eventLocation: resolved.eventLocation,
          eventUrl: resolved.eventUrl,
          timeframeLabel: win.timeframeLabel,
          customSubject: resolved.customSubject,
          customBodyHtml: resolved.customBodyHtml,
        }).catch((err: Error) =>
          logger.error('Scheduler: Failed to send event reminder', {
            templateKey: win.templateKey,
            registrationId: registration.id,
            error: err.message,
          })
        );
      }
    }
  }

  // 2. Event-Day Attendance Check (sent once on the event's local calendar day)
  const dayWindowStart = new Date(now.getTime() - 18 * 3600_000);
  const dayWindowEnd = new Date(now.getTime() + 24 * 3600_000);
  const dayEvents = await prisma.event.findMany({
    where: {
      status: 'PUBLISHED',
      deletedAt: null,
      endDate: { gt: now },
      startDate: {
        gte: dayWindowStart,
        lte: dayWindowEnd,
      },
    },
    include: {
      organizer: {
        select: {
          id: true,
          profile: { select: { firstName: true, lastName: true, company: true } },
        },
      },
      registrations: {
        where: {
          status: 'REGISTERED',
          checkedIn: false,
          dayCheckSentAt: null,
        },
        include: {
          user: {
            include: { profile: true },
          },
        },
      },
    },
  });

  for (const event of dayEvents) {
    const nowLocal = getLocalDateParts(now, event.timezone);
    const startLocal = getLocalDateParts(new Date(event.startDate), event.timezone);
    const isEventDay = nowLocal.dateKey === startLocal.dateKey;
    const msUntilStart = new Date(event.startDate).getTime() - now.getTime();
    if (!isEventDay || (nowLocal.hour < 7 && msUntilStart > 8 * 3600_000)) {
      continue;
    }

    for (const registration of event.registrations) {
      const token = registration.attendanceToken || crypto.randomBytes(24).toString('hex');
      const claimed = await prisma.eventRegistration.updateMany({
        where: { id: registration.id, dayCheckSentAt: null },
        data: {
          dayCheckSentAt: now,
          attendanceToken: token,
        },
      });
      if (claimed.count === 0) continue;

      const name = registration.user.profile?.firstName?.trim() || registration.user.email;
      const resolved = resolveEventEmailContent(event, name, 'eventDayCheck');
      if (!resolved.enabled) continue;

      const confirmUrl = `${env.FRONTEND_URL}/attendance-check/${token}?response=attending`;
      const declineUrl = `${env.FRONTEND_URL}/attendance-check/${token}?response=not_attending`;

      addEmailJob('eventDayCheck', {
        to: registration.user.email,
        name,
        eventTitle: event.title,
        eventDate: resolved.eventDate,
        eventLocation: resolved.eventLocation,
        eventUrl: resolved.eventUrl,
        confirmUrl,
        declineUrl,
        customSubject: resolved.customSubject,
        customBodyHtml: resolved.customBodyHtml,
      }).catch((err: Error) =>
        logger.error('Scheduler: Failed to send event-day attendance check', {
          registrationId: registration.id,
          error: err.message,
        })
      );
    }
  }
}

export const initScheduler = (): void => {
  // Clean expired tokens from Redis - every day at midnight
  cron.schedule('0 0 * * *', async () => {
    logger.info('Scheduler: Cleaning expired tokens...');
    try {
      // Redis TTL handles expiration automatically, but we clean DB refresh tokens
      const expiredTokens = await prisma.refreshToken.deleteMany({
        where: { expiresAt: { lt: new Date() } },
      });
      logger.info(`Scheduler: Cleaned ${expiredTokens.count} expired DB refresh tokens`);
    } catch (error) {
      logger.error('Scheduler: Error cleaning expired tokens', { error });
    }
  });

  // Send automated event reminders (3d, 1d, 12h) and event-day attendance checks - every hour
  cron.schedule('0 * * * *', async () => {
    logger.info('Scheduler: Checking for event reminders and event-day checks...');
    try {
      await processScheduledEventNotifications();
    } catch (error) {
      logger.error('Scheduler: Error sending event notifications', { error });
    }
  });

  // Catch up any missed reminders shortly after server startup (useful on free-tier cold wakes).
  const startupTimer = setTimeout(() => {
    processScheduledEventNotifications().catch((error) =>
      logger.error('Scheduler: Startup catch-up notification check failed', { error })
    );
  }, 15_000);
  startupTimer.unref?.();

  // Weekly leaderboard recalculation - every Sunday at 2am
  cron.schedule('0 2 * * 0', async () => {
    logger.info('Scheduler: Recalculating leaderboard rankings...');
    try {
      // Rankings are computed on-the-fly based on fkScore, so this job
      // can do cleanup / notifications for top movers
      const topUsers = await prisma.gamification.findMany({
        take: 10,
        orderBy: { fkScore: 'desc' },
        include: {
          user: {
            include: {
              profile: { select: { firstName: true, lastName: true } },
            },
          },
        },
      });

      logger.info('Scheduler: Leaderboard top 10 recalculated', {
        count: topUsers.length,
      });
    } catch (error) {
      logger.error('Scheduler: Error recalculating leaderboard', { error });
    }
  });

  // Daily analytics snapshot - every day at 1am
  cron.schedule('0 1 * * *', async () => {
    logger.info('Scheduler: Generating daily analytics snapshot...');
    try {
      const [totalUsers, totalEvents, totalConnections, activeFounderCards] = await Promise.all([
        prisma.user.count({ where: { deletedAt: null } }),
        prisma.event.count({ where: { deletedAt: null } }),
        prisma.connection.count({ where: { status: 'ACCEPTED' } }),
        prisma.founderCard.count({ where: { status: 'ACTIVE' } }),
      ]);

      const snapshot = {
        date: new Date().toISOString().split('T')[0],
        totalUsers,
        totalEvents,
        totalConnections,
        activeFounderCards,
      };

      // Store in Redis as a daily snapshot
      await redis.setex(
        `analytics:daily:${snapshot.date}`,
        7 * 24 * 60 * 60, // 7 days TTL
        JSON.stringify(snapshot)
      );

      logger.info('Scheduler: Daily analytics snapshot saved', snapshot);
    } catch (error) {
      logger.error('Scheduler: Error generating analytics snapshot', { error });
    }
  });

  // Mark completed events - every hour
  cron.schedule('30 * * * *', async () => {
    try {
      const updated = await prisma.event.updateMany({
        where: {
          status: 'PUBLISHED',
          endDate: { lt: new Date() },
          deletedAt: null,
        },
        data: { status: 'COMPLETED' },
      });

      if (updated.count > 0) {
        logger.info(`Scheduler: Marked ${updated.count} events as completed`);
      }
    } catch (error) {
      logger.error('Scheduler: Error marking events as completed', { error });
    }
  });

  // Post-event recap — every hour, find events that ended 24h–7d ago without
  // a recap sent yet, then for each checked-in attendee email + notify the
  // people-you-met digest.
  cron.schedule('15 * * * *', async () => {
    try {
      const now = new Date();
      const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      const horizon = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

      const events = await prisma.event.findMany({
        where: {
          deletedAt: null,
          recapSentAt: null,
          endDate: { lt: since, gt: horizon },
        },
        select: { id: true, title: true },
      });

      for (const event of events) {
        const checkedIn = await prisma.eventRegistration.findMany({
          where: { eventId: event.id, checkedIn: true, status: { not: 'CANCELLED' } },
          select: {
            userId: true,
            user: {
              select: { email: true, profile: { select: { firstName: true, lastName: true } } },
            },
          },
        });

        const connections = await prisma.connection.findMany({
          where: { eventId: event.id, status: 'ACCEPTED' },
          select: {
            requesterId: true,
            receiverId: true,
            requester: { select: { profile: { select: { firstName: true, lastName: true } } } },
            receiver: { select: { profile: { select: { firstName: true, lastName: true } } } },
          },
        });

        for (const reg of checkedIn) {
          const myConnections = connections.filter(
            (c) => c.requesterId === reg.userId || c.receiverId === reg.userId
          );
          if (myConnections.length === 0) continue;

          const others = myConnections.map((c) => {
            const otherProfile =
              c.requesterId === reg.userId ? c.receiver.profile : c.requester.profile;
            return otherProfile
              ? `${otherProfile.firstName} ${otherProfile.lastName}`.trim()
              : 'A founder';
          });
          const name = reg.user.profile
            ? `${reg.user.profile.firstName} ${reg.user.profile.lastName}`.trim()
            : reg.user.email;
          const recapUrl = `${env.FRONTEND_URL}/people-i-met`;

          sendEmail(
            reg.user.email,
            `You met ${myConnections.length} at ${event.title}`,
            eventRecapEmail(name, event.title, myConnections.length, others, recapUrl)
          ).catch(() => {});
          notificationsService
            .createNotification(
              reg.userId,
              'SYSTEM',
              `You met ${myConnections.length} at ${event.title}`,
              'Tap to revisit your network from this event.',
              { eventId: event.id }
            )
            .catch(() => {});
        }

        await prisma.event.update({
          where: { id: event.id },
          data: { recapSentAt: new Date() },
        });
      }

      if (events.length > 0) {
        logger.info(`Scheduler: sent recap for ${events.length} event(s)`);
      }
    } catch (error) {
      logger.error('Scheduler: Error sending event recaps', { error });
    }
  });

  // One-hour-before in-app reminder — every 15 minutes, find events starting in
  // ~60–75 min and push an in-app notification to confirmed attendees. De-duped
  // per event via a Redis key (2h TTL) so each event's guests are nudged once.
  cron.schedule('*/15 * * * *', async () => {
    try {
      const now = new Date();
      const in60 = new Date(now.getTime() + 60 * 60 * 1000);
      const in75 = new Date(now.getTime() + 75 * 60 * 1000);

      const events = await prisma.event.findMany({
        where: {
          status: 'PUBLISHED',
          deletedAt: null,
          startDate: { gte: in60, lte: in75 },
        },
        include: {
          registrations: { where: { status: 'REGISTERED' }, select: { userId: true } },
        },
      });

      for (const event of events) {
        const dedupeKey = `evt-1h-reminder:${event.id}`;
        const already = await redis.get(dedupeKey).catch(() => null);
        if (already) continue;
        await redis.setex(dedupeKey, 2 * 60 * 60, '1').catch(() => {});

        const userIds = event.registrations.map((r) => r.userId);
        if (userIds.length === 0) continue;
        await notificationsService
          .createBulkNotifications(
            userIds,
            'EVENT_REMINDER',
            `Starting soon: ${event.title}`,
            `"${event.title}" begins in about an hour.`,
            { eventId: event.id }
          )
          .catch(() => {});
      }

      if (events.length > 0) {
        logger.info(`Scheduler: 1-hour reminders pushed for ${events.length} event(s)`);
      }
    } catch (error) {
      logger.error('Scheduler: Error sending 1-hour reminders', { error });
    }
  });

  // Connection follow-up reminders — every hour, find due reminders that haven't
  // been sent and push an in-app notification to the owner, then mark as reminded.
  cron.schedule('0 * * * *', async () => {
    try {
      const now = new Date();
      const due = await prisma.connectionMeta.findMany({
        where: { followUpAt: { lte: now }, followUpDone: false, remindedAt: null },
        take: 200,
        include: {
          connection: {
            include: {
              requester: {
                select: { id: true, profile: { select: { firstName: true, lastName: true } } },
              },
              receiver: {
                select: { id: true, profile: { select: { firstName: true, lastName: true } } },
              },
            },
          },
        },
      });

      for (const m of due) {
        const other =
          m.connection.requester.id === m.userId ? m.connection.receiver : m.connection.requester;
        const name = other.profile
          ? `${other.profile.firstName ?? ''} ${other.profile.lastName ?? ''}`.trim() ||
            'your connection'
          : 'your connection';

        await notificationsService
          .createNotification(
            m.userId,
            'SYSTEM',
            'Follow-up reminder',
            `Time to follow up with ${name}.`,
            { connectionId: m.connectionId, userId: other.id }
          )
          .catch(() => {});

        await prisma.connectionMeta
          .update({ where: { id: m.id }, data: { remindedAt: now } })
          .catch(() => {});
      }

      if (due.length > 0) {
        logger.info(`Scheduler: ${due.length} connection follow-up reminder(s) sent`);
      }
    } catch (error) {
      logger.error('Scheduler: Error sending follow-up reminders', { error });
    }
  });

  // Retry pending Razorpay Route transfers — every 6 hours.
  // Fires when a payment was captured but the organizer's linked account wasn't
  // activated yet (transferStatus = 'pending'). Once activated we push the transfer.
  cron.schedule('0 */6 * * *', async () => {
    try {
      const pending = await prisma.payment.findMany({
        where: { status: 'PAID', transferStatus: 'pending' },
        include: {
          event: {
            select: {
              organizer: {
                select: {
                  id: true,
                  profile: {
                    select: { razorpayAccountId: true, razorpayAccountStatus: true },
                  },
                },
              },
            },
          },
        },
        take: 100,
      });

      if (pending.length === 0) return;

      const razorpayRouteService = (await import('@modules/payments/razorpay-route.service'))
        .default;
      let retried = 0;

      for (const payment of pending) {
        const organizer = payment.event.organizer;
        if (!organizer.profile?.razorpayAccountId) continue;

        // Refresh account status from Razorpay before attempting transfer
        const status = await razorpayRouteService
          .refreshAccountStatus(organizer.id)
          .catch(() => null);

        if (status !== 'activated') continue;

        if (!payment.razorpayPaymentId) continue;

        await razorpayRouteService
          .transferToOrganizer(
            payment.razorpayPaymentId,
            organizer.profile.razorpayAccountId,
            Number(payment.organizerEarning ?? 0),
            payment.id
          )
          .catch((err: Error) =>
            logger.error('Scheduler: Route transfer retry failed', {
              paymentId: payment.id,
              err: err.message,
            })
          );

        retried++;
      }

      if (retried > 0) {
        logger.info(`Scheduler: Retried ${retried} pending Route transfer(s)`);
      }
    } catch (error) {
      logger.error('Scheduler: Error retrying pending Route transfers', { error });
    }
  });

  void TOKEN_TTL; // suppress unused warning
  logger.info('Scheduler: All cron jobs initialized');
};
