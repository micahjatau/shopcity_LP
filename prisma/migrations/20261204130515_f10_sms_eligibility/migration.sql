-- Add SMS eligibility to the existing F10 advisory preflight.
-- This migration does not alter cron.job, pg_net queues, or business rows.
-- Provider credentials are never stored or read by the eligibility SQL.

CREATE TABLE shopcity_scheduler.sms_dispatch_control (
  singleton smallint PRIMARY KEY DEFAULT 1 CHECK (singleton = 1),
  sms_enabled boolean NOT NULL DEFAULT false,
  provider_ready boolean NOT NULL DEFAULT false,
  sms_not_before timestamptz,
  updated_at timestamptz NOT NULL DEFAULT statement_timestamp()
);

INSERT INTO shopcity_scheduler.sms_dispatch_control (
  singleton,
  sms_enabled,
  provider_ready,
  sms_not_before
)
VALUES (1, false, false, NULL);

ALTER TABLE shopcity_scheduler.sms_dispatch_control ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE shopcity_scheduler.sms_dispatch_control FROM PUBLIC;

DO $roles$
DECLARE
  role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON TABLE shopcity_scheduler.sms_dispatch_control FROM %I', role_name);
    END IF;
  END LOOP;
END;
$roles$;

DO $cron_role$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'postgres') THEN
    GRANT SELECT, UPDATE ON TABLE shopcity_scheduler.sms_dispatch_control TO postgres;
  END IF;
END;
$cron_role$;

CREATE OR REPLACE FUNCTION shopcity_scheduler.f10_has_eligible_work(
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

  IF shopcity_scheduler.f10_has_eligible_non_sms_work(
    p_now,
    p_recovery_threshold_ms
  ) THEN
    RETURN true;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public."OutboxEvent" AS event
    CROSS JOIN shopcity_scheduler.sms_dispatch_control AS control
    LEFT JOIN public."SmsMessage" AS message
      ON message."tenantId" = event."tenantId"
     AND message."outboxEventId" = event."id"
    WHERE event."eventType" = 'sms.send'
      AND control.singleton = 1
      AND control.sms_enabled
      AND control.provider_ready
      AND control.sms_not_before IS NOT NULL
      AND event."createdAt" >= (control.sms_not_before AT TIME ZONE 'UTC')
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
      AND (
        message."id" IS NULL
        OR (
          message."status" NOT IN ('SENT', 'DELIVERED', 'SUPPRESSED')
          AND message."deadLetteredAt" IS NULL
          AND (message."nextAttemptAt" IS NULL OR message."nextAttemptAt" <= utc_now)
          AND (
            message."failureCategory" IS DISTINCT FROM 'provider-submission-in-progress'
            OR (
              message."lastAttemptAt" IS NOT NULL
              AND message."lastAttemptAt" <= stale_cutoff
            )
          )
        )
      )
  );
END;
$function$;

REVOKE ALL ON FUNCTION shopcity_scheduler.f10_has_eligible_work(timestamptz, integer) FROM PUBLIC;

DO $cron_role$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'postgres') THEN
    GRANT USAGE ON SCHEMA shopcity_scheduler TO postgres;
    GRANT EXECUTE ON FUNCTION shopcity_scheduler.f10_has_eligible_work(timestamptz, integer) TO postgres;
  END IF;
END;
$cron_role$;

DO $roles$
DECLARE
  role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION shopcity_scheduler.f10_has_eligible_work(timestamptz, integer) FROM %I', role_name);
    END IF;
  END LOOP;
END;
$roles$;

-- Match the existing non-SMS partial-index predicates for bounded SMS preflight scans.
-- Prisma wraps migrations in a transaction; shared application requires a separate DDL-lock approval.
CREATE INDEX "OutboxEvent_scheduler_sms_retryable_due_idx"
  ON public."OutboxEvent" ("nextAttemptAt")
  WHERE "eventType" = 'sms.send'
    AND "status" IN ('PENDING', 'FAILED')
    AND "deadLetteredAt" IS NULL
    AND "processedAt" IS NULL;

CREATE INDEX "OutboxEvent_scheduler_sms_queued_recovery_idx"
  ON public."OutboxEvent" ("updatedAt")
  WHERE "eventType" = 'sms.send'
    AND "status" = 'QUEUED'
    AND "deadLetteredAt" IS NULL
    AND "processedAt" IS NULL;

CREATE INDEX "OutboxEvent_scheduler_sms_published_recovery_idx"
  ON public."OutboxEvent" ("publishedAt", "updatedAt")
  WHERE "eventType" = 'sms.send'
    AND "status" = 'PUBLISHED'
    AND "deadLetteredAt" IS NULL
    AND "processedAt" IS NULL;
