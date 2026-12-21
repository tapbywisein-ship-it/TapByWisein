import { Router } from 'express';
import organizerController from './organizer.controller';
import { authenticate } from '@middlewares/authenticate';
import { authorize } from '@middlewares/authorize';
import { uploadCsvSingle } from '@middlewares/upload';
import { validate } from '@middlewares/validate';
import {
  updateLeadStatusSchema,
  sendEventBlastSchema,
  sendAttendeeBlastSchema,
  checkInAttendeeSchema,
  createCouponSchema,
  addCoorganizerSchema,
  createSpeakerSchema,
  createAgendaItemSchema,
  createQuestionSchema,
  updateQuestionSchema,
  registrationActionSchema,
  setEventRoleSchema,
  generateEmailTemplatesSchema,
} from './organizer.validation';

const router = Router();

// All routes require authentication and ORGANIZER role (ADMIN also allowed)
router.use(authenticate, authorize('ORGANIZER', 'ADMIN'));

router.get('/dashboard', organizerController.getDashboardStats.bind(organizerController));
router.post(
  '/events/generate-email-templates',
  validate(generateEmailTemplatesSchema),
  organizerController.generateEmailTemplates.bind(organizerController)
);
router.get('/leads', organizerController.getLeads.bind(organizerController));
router.put(
  '/leads/:id',
  validate(updateLeadStatusSchema),
  organizerController.updateLeadStatus.bind(organizerController)
);
router.get('/leads/export', organizerController.exportLeads.bind(organizerController));
router.get('/attendees', organizerController.getAttendeeDirectory.bind(organizerController));
router.post(
  '/attendees/blast',
  validate(sendAttendeeBlastSchema),
  organizerController.sendAttendeeBlast.bind(organizerController)
);

// Razorpay Route payout account
router.get('/payouts/account', organizerController.getRouteAccount.bind(organizerController));
router.post('/payouts/onboard', organizerController.onboardRoute.bind(organizerController));
router.post(
  '/payouts/refresh-status',
  organizerController.refreshRouteStatus.bind(organizerController)
);
router.get(
  '/events/:id/analytics',
  organizerController.getEventAnalytics.bind(organizerController)
);
router.post(
  '/events/:id/blast',
  validate(sendEventBlastSchema),
  organizerController.sendEventBlast.bind(organizerController)
);
router.post(
  '/events/:id/checkin',
  validate(checkInAttendeeSchema),
  organizerController.checkInAttendee.bind(organizerController)
);
router.get('/events/:id/guests', organizerController.getEventGuests.bind(organizerController));

// Phase 5 — co-organizers
router.get(
  '/events/:id/coorganizers',
  organizerController.listCoorganizers.bind(organizerController)
);
router.post(
  '/events/:id/coorganizers',
  validate(addCoorganizerSchema),
  organizerController.addCoorganizer.bind(organizerController)
);
router.delete(
  '/events/:id/coorganizers/:userId',
  organizerController.removeCoorganizer.bind(organizerController)
);

// Phase 5 — speakers + agenda
router.post(
  '/events/:id/speakers',
  validate(createSpeakerSchema),
  organizerController.createSpeaker.bind(organizerController)
);
router.delete(
  '/events/:id/speakers/:speakerId',
  organizerController.deleteSpeaker.bind(organizerController)
);
router.post(
  '/events/:id/agenda',
  validate(createAgendaItemSchema),
  organizerController.createAgendaItem.bind(organizerController)
);
router.delete(
  '/events/:id/agenda/:itemId',
  organizerController.deleteAgendaItem.bind(organizerController)
);

// Phase 5 — custom registration questions
router.post(
  '/events/:id/questions',
  validate(createQuestionSchema),
  organizerController.createEventQuestion.bind(organizerController)
);
router.patch(
  '/events/:id/questions/:questionId',
  validate(updateQuestionSchema),
  organizerController.updateEventQuestion.bind(organizerController)
);
router.delete(
  '/events/:id/questions/:questionId',
  organizerController.deleteEventQuestion.bind(organizerController)
);

// Phase 5 — pending-approval queue
router.get(
  '/events/:id/pending-approvals',
  organizerController.listPendingRegistrations.bind(organizerController)
);
router.post(
  '/events/:id/registrations/:regId/action',
  validate(registrationActionSchema),
  organizerController.actionPendingRegistration.bind(organizerController)
);

// Phase 3 — event-scoped role management
router.patch(
  '/events/:id/attendees/:userId/role',
  validate(setEventRoleSchema),
  organizerController.setEventRole.bind(organizerController)
);

// Organizer-initiated refund (cancels + refunds the attendee's paid ticket)
router.post(
  '/events/:id/attendees/:userId/refund',
  organizerController.refundAttendee.bind(organizerController)
);

// Phase 3 — CSV attendee import (dryRun=1 returns preview, dryRun=0 commits)
router.post(
  '/events/:id/attendees/import',
  uploadCsvSingle('file'),
  organizerController.importAttendees.bind(organizerController)
);

// Phase 3 — networking analytics
router.get(
  '/events/:id/networking-analytics',
  organizerController.getNetworkingAnalytics.bind(organizerController)
);

// Curated intros — best attendee pairs to introduce
router.get('/events/:id/matchmaking', organizerController.getMatchmaking.bind(organizerController));

// Past email blasts for an event
router.get('/events/:id/blasts', organizerController.getEventBlasts.bind(organizerController));

// Coupon CRUD (per-event % discount codes)
router.get('/events/:id/coupons', organizerController.listCoupons.bind(organizerController));
router.post(
  '/events/:id/coupons',
  validate(createCouponSchema),
  organizerController.createCoupon.bind(organizerController)
);
router.delete(
  '/events/:id/coupons/:couponId',
  organizerController.deleteCoupon.bind(organizerController)
);

// Duplicate event + export attendees CSV
router.post('/events/:id/duplicate', organizerController.duplicateEvent.bind(organizerController));
router.get(
  '/events/:id/attendees/export',
  organizerController.exportAttendeesCsv.bind(organizerController)
);

export default router;
