-- Optional event-level organizer display fields (overrides account profile under "Hosted by" when set).
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "organizerName" TEXT;
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "organizerCompany" TEXT;
