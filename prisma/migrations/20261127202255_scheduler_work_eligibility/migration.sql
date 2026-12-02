-- Read-only advisory scheduler eligibility. This migration does not alter cron.job,
-- pg_net queues, schedule activity, HTTP targets, or business rows.
-- Nest/Prisma stores relevant naive DateTime values as UTC wall time; normalize
-- each timestamptz reference to UTC-naive once, never the indexed column.
CREATE SCHEMA IF NOT EXISTS shopcity_scheduler;
REVOKE ALL ON SCHEMA shopcity_scheduler FROM PUBLIC;

DO $roles$
DECLARE
  role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON SCHEMA shopcity_scheduler FROM %I', role_name);
    END IF;
  END LOOP;
END;
$roles$;

CREATE OR REPLACE FUNCTION shopcity_scheduler.f0_has_eligible_work(
  p_now timestamptz DEFAULT statement_timestamp()
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
DECLARE
  utc_now timestamp without time zone;
BEGIN
  IF p_now IS NULL THEN
    RAISE EXCEPTION 'F0 eligibility timestamp must not be null';
  END IF;

  utc_now := p_now AT TIME ZONE 'UTC';

  RETURN EXISTS (
    SELECT 1
    FROM public."Approval" AS approval
    WHERE approval."status" = 'PENDING'
      AND approval."expiresAt" <= utc_now
  );
END;
$function$;

CREATE OR REPLACE FUNCTION shopcity_scheduler.f1_has_eligible_work(
  p_now timestamptz DEFAULT statement_timestamp()
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
DECLARE
  utc_now timestamp without time zone;
BEGIN
  IF p_now IS NULL THEN
    RAISE EXCEPTION 'F1 eligibility timestamp must not be null';
  END IF;

  utc_now := p_now AT TIME ZONE 'UTC';

  RETURN EXISTS (
    SELECT 1
    FROM public."CreditLot" AS lot
    WHERE lot."remainingAmountKobo" > 0
      AND lot."expiresAt" <= utc_now
  );
END;
$function$;

CREATE OR REPLACE FUNCTION shopcity_scheduler.f2_has_eligible_work(
  p_now timestamptz,
  p_reminder_days integer
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
DECLARE
  utc_now timestamp without time zone;
  reminder_date timestamp without time zone;
  reminder_date_end timestamp without time zone;
BEGIN
  IF p_now IS NULL THEN
    RAISE EXCEPTION 'F2 eligibility timestamp must not be null';
  END IF;
  IF p_reminder_days IS NULL OR p_reminder_days <= 0 THEN
    RAISE EXCEPTION 'F2 reminder days must be a positive integer';
  END IF;

  utc_now := p_now AT TIME ZONE 'UTC';
  reminder_date := date_trunc('day', utc_now)
    + (p_reminder_days * interval '1 day');
  reminder_date_end := reminder_date + interval '1 day';

  RETURN EXISTS (
    SELECT 1
    FROM (
      SELECT lot."tenantId", lot."customerId", customer."phoneE164"
      FROM public."CreditLot" AS lot
      JOIN public."Customer" AS customer
        ON customer."tenantId" = lot."tenantId"
       AND customer."id" = lot."customerId"
      WHERE lot."remainingAmountKobo" > 0
        AND lot."expiresAt" >= reminder_date
        AND lot."expiresAt" < reminder_date_end
        AND NOT EXISTS (
          SELECT 1
          FROM public."CreditExpiryReminder" AS reminder
          WHERE reminder."tenantId" = lot."tenantId"
            AND reminder."customerId" = lot."customerId"
            AND reminder."reminderDate" = reminder_date
        )
      GROUP BY lot."tenantId", lot."customerId", customer."phoneE164"
      LIMIT 1
    ) AS candidates
  );
END;
$function$;

CREATE OR REPLACE FUNCTION shopcity_scheduler.f9_has_eligible_work(
  p_now timestamptz DEFAULT statement_timestamp()
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
DECLARE
  utc_now timestamp without time zone;
  retention_cutoff timestamp without time zone;
BEGIN
  IF p_now IS NULL THEN
    RAISE EXCEPTION 'F9 eligibility timestamp must not be null';
  END IF;

  utc_now := p_now AT TIME ZONE 'UTC';
  retention_cutoff := utc_now - interval '30 days';

  RETURN EXISTS (
    SELECT 1
    FROM public."PilotOperationsSnapshot" AS snapshot
    WHERE snapshot."capturedAt" < retention_cutoff
  );
END;
$function$;

CREATE OR REPLACE FUNCTION shopcity_scheduler.f10_has_eligible_non_sms_work(
  p_now timestamptz,
  p_recovery_threshold_ms integer
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
DECLARE
  utc_now timestamp without time zone;
  stale_cutoff timestamp without time zone;
BEGIN
  IF p_now IS NULL THEN
    RAISE EXCEPTION 'F10 eligibility timestamp must not be null';
  END IF;
  IF p_recovery_threshold_ms IS NULL OR p_recovery_threshold_ms < 1000 THEN
    RAISE EXCEPTION 'F10 recovery threshold must be at least 1000 milliseconds';
  END IF;

  utc_now := p_now AT TIME ZONE 'UTC';
  stale_cutoff := utc_now - (p_recovery_threshold_ms * interval '1 millisecond');

  RETURN EXISTS (
    SELECT 1
    FROM public."OutboxEvent" AS event
    WHERE event."eventType" IN ('fraud.evaluate', 'report.refresh')
      AND event."deadLetteredAt" IS NULL
      AND event."processedAt" IS NULL
      AND (
        (
          event."status" IN ('PENDING', 'FAILED')
          AND (event."nextAttemptAt" IS NULL OR event."nextAttemptAt" <= utc_now)
        )
        OR (
          event."status" = 'QUEUED'
          AND event."updatedAt" <= stale_cutoff
        )
        OR (
          event."status" = 'PUBLISHED'
          AND (
            (event."publishedAt" IS NOT NULL AND event."publishedAt" <= stale_cutoff)
            OR (event."publishedAt" IS NULL AND event."updatedAt" <= stale_cutoff)
          )
        )
      )
  );
END;
$function$;

REVOKE ALL ON FUNCTION shopcity_scheduler.f0_has_eligible_work(timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION shopcity_scheduler.f1_has_eligible_work(timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION shopcity_scheduler.f2_has_eligible_work(timestamptz, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION shopcity_scheduler.f9_has_eligible_work(timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION shopcity_scheduler.f10_has_eligible_non_sms_work(timestamptz, integer) FROM PUBLIC;

DO $cron_role$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'postgres') THEN
    GRANT USAGE ON SCHEMA shopcity_scheduler TO postgres;
    GRANT EXECUTE ON FUNCTION shopcity_scheduler.f0_has_eligible_work(timestamptz) TO postgres;
    GRANT EXECUTE ON FUNCTION shopcity_scheduler.f1_has_eligible_work(timestamptz) TO postgres;
    GRANT EXECUTE ON FUNCTION shopcity_scheduler.f2_has_eligible_work(timestamptz, integer) TO postgres;
    GRANT EXECUTE ON FUNCTION shopcity_scheduler.f9_has_eligible_work(timestamptz) TO postgres;
    GRANT EXECUTE ON FUNCTION shopcity_scheduler.f10_has_eligible_non_sms_work(timestamptz, integer) TO postgres;
  END IF;
END;
$cron_role$;

DO $roles$
DECLARE
  role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION shopcity_scheduler.f0_has_eligible_work(timestamptz) FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON FUNCTION shopcity_scheduler.f1_has_eligible_work(timestamptz) FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON FUNCTION shopcity_scheduler.f2_has_eligible_work(timestamptz, integer) FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON FUNCTION shopcity_scheduler.f9_has_eligible_work(timestamptz) FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON FUNCTION shopcity_scheduler.f10_has_eligible_non_sms_work(timestamptz, integer) FROM %I', role_name);
    END IF;
  END LOOP;
END;
$roles$;

-- One partial index serves the global F1 due order and F2 reminder-window
-- range; included tenant/customer values support F2 grouping without a second
-- duplicate partial index over the same positive-balance rows.
CREATE INDEX IF NOT EXISTS "CreditLot_scheduler_expiry_due_idx"
  ON public."CreditLot" ("expiresAt", "earnedAt", "id")
  INCLUDE ("tenantId", "customerId")
  WHERE "remainingAmountKobo" > 0;

-- Narrow partial indexes support the same event type/status/terminal predicates
-- used above. Their size is limited to outstanding fraud/report refresh work.
-- Prisma wraps migrations in a transaction, so these are regular (blocking) DDL;
-- shared-environment deployment requires a separately approved lock/backup gate.
CREATE INDEX IF NOT EXISTS "OutboxEvent_scheduler_retryable_due_idx"
  ON public."OutboxEvent" ("nextAttemptAt")
  WHERE "eventType" IN ('fraud.evaluate', 'report.refresh')
    AND "status" IN ('PENDING', 'FAILED')
    AND "deadLetteredAt" IS NULL
    AND "processedAt" IS NULL;

CREATE INDEX IF NOT EXISTS "OutboxEvent_scheduler_queued_recovery_idx"
  ON public."OutboxEvent" ("updatedAt")
  WHERE "eventType" IN ('fraud.evaluate', 'report.refresh')
    AND "status" = 'QUEUED'
    AND "deadLetteredAt" IS NULL
    AND "processedAt" IS NULL;

CREATE INDEX IF NOT EXISTS "OutboxEvent_scheduler_published_recovery_idx"
  ON public."OutboxEvent" ("publishedAt", "updatedAt")
  WHERE "eventType" IN ('fraud.evaluate', 'report.refresh')
    AND "status" = 'PUBLISHED'
    AND "deadLetteredAt" IS NULL
    AND "processedAt" IS NULL;
