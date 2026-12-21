-- Add organizer-customizable automated email templates on events and reminder/attendance-check tracking on registrations.
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "emailTemplates" JSONB;

ALTER TABLE "event_registrations" ADD COLUMN IF NOT EXISTS "reminder3dSentAt" TIMESTAMP(3);
ALTER TABLE "event_registrations" ADD COLUMN IF NOT EXISTS "reminder1dSentAt" TIMESTAMP(3);
ALTER TABLE "event_registrations" ADD COLUMN IF NOT EXISTS "reminder12hSentAt" TIMESTAMP(3);
ALTER TABLE "event_registrations" ADD COLUMN IF NOT EXISTS "dayCheckSentAt" TIMESTAMP(3);
ALTER TABLE "event_registrations" ADD COLUMN IF NOT EXISTS "attendanceToken" TEXT;
ALTER TABLE "event_registrations" ADD COLUMN IF NOT EXISTS "attendanceConfirmed" BOOLEAN;
ALTER TABLE "event_registrations" ADD COLUMN IF NOT EXISTS "attendanceRespondedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX IF NOT EXISTS "event_registrations_attendanceToken_key"
  ON "event_registrations"("attendanceToken");
