-- Durable tenant-scoped report work, transaction-coalesced invalidation, and
-- read-only F7 eligibility. No Cron, pg_net, schedule, business, or report row
-- is changed by this migration. All source invalidations commit/rollback with
-- the source transaction.

CREATE TABLE public."ReportMaterializationWork" (
  "tenantId" TEXT NOT NULL,
  "sourceGeneration" BIGINT NOT NULL DEFAULT 1,
  "materializedGeneration" BIGINT NOT NULL DEFAULT 0,
  "configurationFingerprint" TEXT,
  "lastAttemptAt" TIMESTAMP(3),
  "nextAttemptAt" TIMESTAMP(3),
  "consecutiveFailures" INTEGER NOT NULL DEFAULT 0,
  "lastFailureCategory" TEXT,
  "leaseToken" TEXT,
  "leaseExpiresAt" TIMESTAMP(3),
  "nextReconciliationAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastMaterializedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReportMaterializationWork_pkey" PRIMARY KEY ("tenantId"),
  CONSTRAINT "ReportMaterializationWork_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES public."Tenant"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ReportMaterializationWork_generation_check"
    CHECK ("sourceGeneration" >= "materializedGeneration" AND "materializedGeneration" >= 0),
  CONSTRAINT "ReportMaterializationWork_failures_check"
    CHECK ("consecutiveFailures" >= 0)
);

-- Existing tenants deliberately begin dirty. New tenants are inserted dirty by
-- a database trigger so an unused tenant is still initialized without API work.
INSERT INTO public."ReportMaterializationWork" (
  "tenantId", "sourceGeneration", "materializedGeneration",
  "nextAttemptAt", "nextReconciliationAt", "createdAt", "updatedAt"
)
SELECT tenant."id", 1, 0,
       statement_timestamp() AT TIME ZONE 'UTC',
       statement_timestamp() AT TIME ZONE 'UTC',
       statement_timestamp() AT TIME ZONE 'UTC',
       statement_timestamp() AT TIME ZONE 'UTC'
FROM public."Tenant" AS tenant
ON CONFLICT ("tenantId") DO NOTHING;

CREATE INDEX "ReportMaterializationWork_dirty_fair_idx"
  ON public."ReportMaterializationWork" ("lastAttemptAt" ASC NULLS FIRST, "tenantId")
  WHERE "sourceGeneration" > "materializedGeneration";
CREATE INDEX "ReportMaterializationWork_reconcile_idx"
  ON public."ReportMaterializationWork" ("nextReconciliationAt", "lastAttemptAt", "tenantId");
CREATE INDEX "ReportMaterializationWork_expired_lease_idx"
  ON public."ReportMaterializationWork" ("leaseExpiresAt", "tenantId")
  WHERE "leaseToken" IS NOT NULL;
CREATE INDEX "ReportMaterializationWork_configuration_idx"
  ON public."ReportMaterializationWork" ("configurationFingerprint", "tenantId");

CREATE TABLE shopcity_scheduler.report_materialization_invalidation (
  "transactionId" BIGINT NOT NULL,
  "tenantId" TEXT NOT NULL,
  PRIMARY KEY ("transactionId", "tenantId")
);
REVOKE ALL ON shopcity_scheduler.report_materialization_invalidation FROM PUBLIC;

CREATE OR REPLACE FUNCTION shopcity_scheduler.queue_report_invalidation_statement()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  new_transition TEXT := NULLIF(TG_ARGV[0], '');
  old_transition TEXT := NULLIF(TG_ARGV[1], '');
  filter_column TEXT := NULLIF(TG_ARGV[2], '');
  filter_value TEXT := NULLIF(TG_ARGV[3], '');
  update_columns TEXT := NULLIF(TG_ARGV[4], '');
  filter_sql TEXT := 'TRUE';
  update_filter_sql TEXT := 'TRUE';
  new_values_sql TEXT;
  old_values_sql TEXT;
  source_sql TEXT;
BEGIN
  IF TG_OP = 'TRUNCATE' THEN
    INSERT INTO shopcity_scheduler.report_materialization_invalidation
      ("transactionId", "tenantId")
    SELECT txid_current(), work."tenantId"
    FROM public."ReportMaterializationWork" AS work
    ON CONFLICT DO NOTHING;
    RETURN NULL;
  END IF;

  IF filter_column IS NOT NULL THEN
    filter_sql := format('changed.%I::text = %L', filter_column, filter_value);
  END IF;

  IF TG_OP = 'INSERT' THEN
    source_sql := format(
      'SELECT DISTINCT changed."tenantId" FROM %I AS changed WHERE %s',
      new_transition, filter_sql
    );
  ELSIF TG_OP = 'DELETE' THEN
    source_sql := format(
      'SELECT DISTINCT changed."tenantId" FROM %I AS changed WHERE %s',
      old_transition, filter_sql
    );
  ELSE
    SELECT
      string_agg(format('%L, new_row.%I', btrim(column_name), btrim(column_name)), ', '),
      string_agg(format('%L, old_row.%I', btrim(column_name), btrim(column_name)), ', ')
    INTO new_values_sql, old_values_sql
    FROM unnest(string_to_array(update_columns, ',')) AS columns(column_name);

    IF filter_column IS NOT NULL THEN
      update_filter_sql := format(
        '(new_row.%I::text = %L OR old_row.%I::text = %L)',
        filter_column, filter_value, filter_column, filter_value
      );
    END IF;

    source_sql := format(
      'SELECT new_row."tenantId" FROM %I AS new_row FULL JOIN %I AS old_row ON new_row."id" = old_row."id" WHERE (new_row."id" IS NULL OR old_row."id" IS NULL OR jsonb_build_object(%s) IS DISTINCT FROM jsonb_build_object(%s)) AND %s AND new_row."tenantId" IS NOT NULL UNION SELECT old_row."tenantId" FROM %I AS new_row FULL JOIN %I AS old_row ON new_row."id" = old_row."id" WHERE (new_row."id" IS NULL OR old_row."id" IS NULL OR jsonb_build_object(%s) IS DISTINCT FROM jsonb_build_object(%s)) AND %s AND old_row."tenantId" IS NOT NULL',
      new_transition, old_transition, new_values_sql, old_values_sql,
      update_filter_sql, new_transition, old_transition,
      new_values_sql, old_values_sql, update_filter_sql
    );
  END IF;

  EXECUTE format(
    'WITH affected AS (%s) INSERT INTO shopcity_scheduler.report_materialization_invalidation ("transactionId", "tenantId") SELECT txid_current(), affected."tenantId" FROM affected WHERE affected."tenantId" IS NOT NULL ORDER BY affected."tenantId" ON CONFLICT DO NOTHING',
    source_sql
  );
  RETURN NULL;
END;
$function$;

-- Nested row triggers are a backstop for FK cascades and source DML performed
-- by other triggers. Direct bulk DML is handled once per statement by transition
-- tables. The transaction-keyed event primary key coalesces all these paths.
CREATE OR REPLACE FUNCTION shopcity_scheduler.queue_report_invalidation_nested()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  old_row JSONB;
  new_row JSONB;
  filter_column TEXT := NULLIF(TG_ARGV[0], '');
  filter_value TEXT := NULLIF(TG_ARGV[1], '');
  old_tenant TEXT;
  new_tenant TEXT;
BEGIN
  IF TG_OP <> 'INSERT' THEN old_row := to_jsonb(OLD); END IF;
  IF TG_OP <> 'DELETE' THEN new_row := to_jsonb(NEW); END IF;

  IF filter_column IS NOT NULL THEN
    IF old_row IS NOT NULL AND old_row ->> filter_column = filter_value THEN
      old_tenant := old_row ->> 'tenantId';
    END IF;
    IF new_row IS NOT NULL AND new_row ->> filter_column = filter_value THEN
      new_tenant := new_row ->> 'tenantId';
    END IF;
  ELSE
    old_tenant := old_row ->> 'tenantId';
    new_tenant := new_row ->> 'tenantId';
  END IF;

  IF old_tenant IS NOT NULL THEN
    INSERT INTO shopcity_scheduler.report_materialization_invalidation
      ("transactionId", "tenantId")
    VALUES (txid_current(), old_tenant)
    ON CONFLICT DO NOTHING;
  END IF;
  IF new_tenant IS NOT NULL THEN
    INSERT INTO shopcity_scheduler.report_materialization_invalidation
      ("transactionId", "tenantId")
    VALUES (txid_current(), new_tenant)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION shopcity_scheduler.apply_report_invalidation_at_commit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  utc_now TIMESTAMP(3) WITHOUT TIME ZONE;
BEGIN
  utc_now := clock_timestamp() AT TIME ZONE 'UTC';
  UPDATE public."ReportMaterializationWork" AS work
  SET "sourceGeneration" = work."sourceGeneration" + 1,
      "nextAttemptAt" = CASE
        WHEN work."nextAttemptAt" IS NULL THEN utc_now
        ELSE LEAST(work."nextAttemptAt", utc_now)
      END,
      "updatedAt" = utc_now
  WHERE work."tenantId" = NEW."tenantId";

  DELETE FROM shopcity_scheduler.report_materialization_invalidation AS queued
  WHERE queued."transactionId" = NEW."transactionId"
    AND queued."tenantId" = NEW."tenantId";
  RETURN NULL;
END;
$function$;

CREATE CONSTRAINT TRIGGER report_materialization_invalidation_commit
AFTER INSERT ON shopcity_scheduler.report_materialization_invalidation
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION shopcity_scheduler.apply_report_invalidation_at_commit();

CREATE OR REPLACE FUNCTION shopcity_scheduler.initialize_report_work_for_tenant()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  utc_now TIMESTAMP(3) WITHOUT TIME ZONE;
BEGIN
  utc_now := statement_timestamp() AT TIME ZONE 'UTC';
  INSERT INTO public."ReportMaterializationWork" (
    "tenantId", "sourceGeneration", "materializedGeneration",
    "nextAttemptAt", "nextReconciliationAt", "createdAt", "updatedAt"
  ) VALUES (
    NEW."id", 1, 0, utc_now, utc_now, utc_now, utc_now
  )
  ON CONFLICT ("tenantId") DO NOTHING;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER tenant_report_materialization_work_init
AFTER INSERT ON public."Tenant"
FOR EACH ROW
EXECUTE FUNCTION shopcity_scheduler.initialize_report_work_for_tenant();

-- DML source coverage. All listed source models carry tenantId. UPDATE OF is
-- restricted to selected/report-relevant fields. The old/new transition union
-- handles tenant moves; AuditLog is filtered to its only report-relevant action.
DO $triggers$
DECLARE
  source RECORD;
BEGIN
  FOR source IN
    SELECT * FROM (VALUES
      ('Branch', 'id,tenantId,timezone', '', ''),
      ('Customer', 'id,tenantId,branchId,createdAt', '', ''),
      ('Card', 'id,tenantId,customerId', '', ''),
      ('Receipt', 'id,tenantId,branchId,customerId,capturedBy,capturedAt,occurredAt,purchaseAmountKobo,normalizedPosReceiptNumber,receiptWeekStart,captureStatus', '', ''),
      ('LoyaltyLedgerEntry', 'id,tenantId,customerId,receiptId,reversesEntryId,type,direction,status,amountKobo,createdBy,createdAt,effectiveAt', '', ''),
      ('CreditLot', 'id,tenantId,customerId,originalAmountKobo,earnedAt,expiresAt,earnLedgerEntryId', '', ''),
      ('CreditExpiry', 'id,tenantId,creditLotId,amountKobo,expiredAt', '', ''),
      ('Redemption', 'id,tenantId,branchId,customerId,requestedAmountKobo,basketAmountKobo,confirmedAmountKobo,status,requestedAt,confirmedAt,rejectedAt,reversedAt', '', ''),
      ('RedemptionAllocation', 'id,tenantId,redemptionId,creditLotId,amountKobo,createdAt', '', ''),
      ('AllocationRestoration', 'id,tenantId,allocationId,amountKobo,createdAt', '', ''),
      ('Approval', 'tenantId,requestedBy,requestedAt,status,receiptId,redemptionId,expiresAt,decidedAt,executedAt', '', ''),
      ('SmsMessage', 'tenantId,receiptId,cardId,status,attempts,deadLetteredAt,queuedAt,createdAt,sentAt,deliveredAt,failedAt,suppressedAt', '', ''),
      ('FraudFlag', 'tenantId,branchId,cashierId,firstDetectedAt', '', ''),
      ('AuditLog', 'id,tenantId,action,entityType,entityId,actorId,createdAt,metadata', 'action', 'RECEIPT_DUPLICATE_ATTEMPT_RECORDED')
    ) AS sources(table_name, update_columns, filter_column, filter_value)
  LOOP
    EXECUTE format(
      'CREATE TRIGGER %I AFTER INSERT ON public.%I REFERENCING NEW TABLE AS report_new_rows FOR EACH STATEMENT EXECUTE FUNCTION shopcity_scheduler.queue_report_invalidation_statement(%L, %L, %L, %L)',
      source.table_name || '_report_invalidation_insert', source.table_name,
      'report_new_rows', '', source.filter_column, source.filter_value
    );
    EXECUTE format(
      'CREATE TRIGGER %I AFTER UPDATE ON public.%I REFERENCING OLD TABLE AS report_old_rows NEW TABLE AS report_new_rows FOR EACH STATEMENT EXECUTE FUNCTION shopcity_scheduler.queue_report_invalidation_statement(%L, %L, %L, %L, %L)',
      source.table_name || '_report_invalidation_update', source.table_name,
      'report_new_rows', 'report_old_rows', source.filter_column,
      source.filter_value, source.update_columns
    );
    EXECUTE format(
      'CREATE TRIGGER %I AFTER DELETE ON public.%I REFERENCING OLD TABLE AS report_old_rows FOR EACH STATEMENT EXECUTE FUNCTION shopcity_scheduler.queue_report_invalidation_statement(%L, %L, %L, %L)',
      source.table_name || '_report_invalidation_delete', source.table_name,
      '', 'report_old_rows', source.filter_column, source.filter_value
    );
    EXECUTE format(
      'CREATE TRIGGER %I AFTER TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION shopcity_scheduler.queue_report_invalidation_statement(%L, %L, %L, %L)',
      source.table_name || '_report_invalidation_truncate', source.table_name,
      '', '', '', ''
    );
    EXECUTE format(
      'CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW WHEN (pg_trigger_depth() > 1) EXECUTE FUNCTION shopcity_scheduler.queue_report_invalidation_nested(%L, %L)',
      source.table_name || '_report_invalidation_nested', source.table_name,
      source.filter_column, source.filter_value
    );
  END LOOP;
END;
$triggers$;

CREATE OR REPLACE FUNCTION shopcity_scheduler.f7_invalidation_coverage_complete()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
  WITH source_tables(table_name) AS (
    VALUES
      ('Branch'), ('Customer'), ('Card'), ('Receipt'),
      ('LoyaltyLedgerEntry'), ('CreditLot'), ('CreditExpiry'), ('Redemption'),
      ('RedemptionAllocation'), ('AllocationRestoration'), ('Approval'),
      ('SmsMessage'), ('FraudFlag'), ('AuditLog')
  ),
  expected_triggers(trigger_name, relation_oid, function_oid) AS (
    SELECT
      source.table_name || trigger_kind.suffix,
      pg_catalog.to_regclass(format('public.%I', source.table_name)),
      pg_catalog.to_regprocedure('shopcity_scheduler.' || trigger_kind.function_name)::oid
    FROM source_tables AS source
    CROSS JOIN (VALUES
      ('_report_invalidation_insert', 'queue_report_invalidation_statement()'),
      ('_report_invalidation_update', 'queue_report_invalidation_statement()'),
      ('_report_invalidation_delete', 'queue_report_invalidation_statement()'),
      ('_report_invalidation_truncate', 'queue_report_invalidation_statement()'),
      ('_report_invalidation_nested', 'queue_report_invalidation_nested()')
    ) AS trigger_kind(suffix, function_name)
    UNION ALL
    SELECT 'tenant_report_materialization_work_init',
           pg_catalog.to_regclass('public."Tenant"'),
           pg_catalog.to_regprocedure('shopcity_scheduler.initialize_report_work_for_tenant()')::oid
    UNION ALL
    SELECT 'report_materialization_invalidation_commit',
           pg_catalog.to_regclass('shopcity_scheduler.report_materialization_invalidation'),
           pg_catalog.to_regprocedure('shopcity_scheduler.apply_report_invalidation_at_commit()')::oid
  )
  SELECT COALESCE(bool_and(EXISTS (
    SELECT 1
    FROM pg_catalog.pg_trigger AS installed
    WHERE installed.tgname = expected.trigger_name
      AND installed.tgrelid = expected.relation_oid
      AND installed.tgfoid = expected.function_oid
      AND NOT installed.tgisinternal
      AND installed.tgenabled IN ('O', 'A')
  )), FALSE)
  FROM expected_triggers AS expected
$function$;

CREATE OR REPLACE FUNCTION shopcity_scheduler.f7_has_eligible_work(
  p_now TIMESTAMPTZ,
  p_configuration_fingerprint TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  utc_now TIMESTAMP(3) WITHOUT TIME ZONE;
BEGIN
  IF p_now IS NULL OR p_configuration_fingerprint IS NULL THEN
    RAISE EXCEPTION 'F7 eligibility inputs must not be null';
  END IF;
  utc_now := p_now AT TIME ZONE 'UTC';

  -- Unknown or disabled trigger coverage is a forced-full-processing condition.
  IF NOT shopcity_scheduler.f7_invalidation_coverage_complete() THEN
    RETURN TRUE;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public."Tenant" AS tenant
    LEFT JOIN public."ReportMaterializationWork" AS work
      ON work."tenantId" = tenant."id"
    WHERE work."tenantId" IS NULL
       OR (
         (work."leaseToken" IS NULL OR work."leaseExpiresAt" <= utc_now)
         AND (work."nextAttemptAt" IS NULL OR work."nextAttemptAt" <= utc_now)
         AND (
           work."sourceGeneration" > work."materializedGeneration"
           OR work."nextReconciliationAt" <= utc_now
           OR work."configurationFingerprint" IS DISTINCT FROM p_configuration_fingerprint
         )
       )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION shopcity_scheduler.claim_f7_work(
  p_now TIMESTAMPTZ,
  p_configuration_fingerprint TEXT,
  p_lease_token TEXT,
  p_lease_seconds INTEGER
)
RETURNS TABLE ("tenantId" TEXT, "leaseToken" TEXT, "sourceGeneration" BIGINT)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  utc_now TIMESTAMP(3) WITHOUT TIME ZONE;
BEGIN
  IF p_now IS NULL OR p_configuration_fingerprint IS NULL
     OR p_lease_token IS NULL OR p_lease_seconds IS NULL
     OR p_lease_seconds < 1 OR p_lease_seconds > 900 THEN
    RAISE EXCEPTION 'Invalid F7 claim inputs';
  END IF;
  utc_now := p_now AT TIME ZONE 'UTC';

  -- Repair a missing row if a privileged/legacy path bypassed tenant init.
  INSERT INTO public."ReportMaterializationWork" (
    "tenantId", "sourceGeneration", "materializedGeneration",
    "nextAttemptAt", "nextReconciliationAt", "createdAt", "updatedAt"
  )
  SELECT tenant."id", 1, 0, utc_now, utc_now, utc_now, utc_now
  FROM public."Tenant" AS tenant
  LEFT JOIN public."ReportMaterializationWork" AS work
    ON work."tenantId" = tenant."id"
  WHERE work."tenantId" IS NULL
  ORDER BY tenant."id"
  ON CONFLICT ON CONSTRAINT "ReportMaterializationWork_pkey" DO NOTHING;

  -- If any invalidation trigger is absent/disabled, process all tenants in
  -- fair one-tenant batches rather than allowing a clean-state skip.
  IF NOT shopcity_scheduler.f7_invalidation_coverage_complete() THEN
    UPDATE public."ReportMaterializationWork" AS work
    SET "nextReconciliationAt" = LEAST(
          work."nextReconciliationAt", p_now AT TIME ZONE 'UTC'
        ),
        "updatedAt" = p_now AT TIME ZONE 'UTC'
    WHERE EXISTS (
      SELECT 1 FROM public."Tenant" AS tenant
      WHERE tenant."id" = work."tenantId"
    );
  END IF;

  RETURN QUERY
  WITH candidate AS (
    SELECT work."tenantId"
    FROM public."ReportMaterializationWork" AS work
    WHERE (work."leaseToken" IS NULL OR work."leaseExpiresAt" <= utc_now)
      AND (work."nextAttemptAt" IS NULL OR work."nextAttemptAt" <= utc_now)
      AND (
        work."sourceGeneration" > work."materializedGeneration"
        OR work."nextReconciliationAt" <= utc_now
        OR work."configurationFingerprint" IS DISTINCT FROM p_configuration_fingerprint
      )
    ORDER BY work."lastAttemptAt" ASC NULLS FIRST,
             work."nextReconciliationAt" ASC,
             work."tenantId" ASC
    LIMIT 1
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public."ReportMaterializationWork" AS work
  SET "leaseToken" = p_lease_token,
      "leaseExpiresAt" = utc_now + (p_lease_seconds * interval '1 second'),
      "lastAttemptAt" = utc_now,
      "nextAttemptAt" = NULL,
      "updatedAt" = utc_now
  FROM candidate
  WHERE work."tenantId" = candidate."tenantId"
  RETURNING work."tenantId", work."leaseToken", work."sourceGeneration";
END;
$function$;

CREATE OR REPLACE FUNCTION shopcity_scheduler.capture_f7_generation(
  p_tenant_id TEXT,
  p_lease_token TEXT
)
RETURNS BIGINT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  captured_generation BIGINT;
BEGIN
  SELECT work."sourceGeneration"
  INTO captured_generation
  FROM public."ReportMaterializationWork" AS work
  WHERE work."tenantId" = p_tenant_id
    AND work."leaseToken" = p_lease_token;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'F7 work lease is not owned';
  END IF;
  RETURN captured_generation;
END;
$function$;

CREATE OR REPLACE FUNCTION shopcity_scheduler.acknowledge_f7_work(
  p_tenant_id TEXT,
  p_lease_token TEXT,
  p_source_generation BIGINT,
  p_configuration_fingerprint TEXT,
  p_materialized_at TIMESTAMPTZ,
  p_next_reconciliation_at TIMESTAMPTZ
)
RETURNS BOOLEAN
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  updated_count INTEGER;
BEGIN
  IF p_tenant_id IS NULL OR p_lease_token IS NULL
     OR p_source_generation IS NULL OR p_configuration_fingerprint IS NULL
     OR p_materialized_at IS NULL OR p_next_reconciliation_at IS NULL
     OR p_next_reconciliation_at <= p_materialized_at THEN
    RAISE EXCEPTION 'Invalid F7 acknowledgement inputs';
  END IF;

  UPDATE public."ReportMaterializationWork" AS work
  SET "materializedGeneration" = p_source_generation,
      "configurationFingerprint" = p_configuration_fingerprint,
      "lastMaterializedAt" = p_materialized_at AT TIME ZONE 'UTC',
      "nextReconciliationAt" = p_next_reconciliation_at AT TIME ZONE 'UTC',
      "consecutiveFailures" = 0,
      "lastFailureCategory" = NULL,
      "leaseToken" = NULL,
      "leaseExpiresAt" = NULL,
      "nextAttemptAt" = NULL,
      "updatedAt" = clock_timestamp() AT TIME ZONE 'UTC'
  WHERE work."tenantId" = p_tenant_id
    AND work."leaseToken" = p_lease_token
    AND work."sourceGeneration" = p_source_generation;

  GET DIAGNOSTICS updated_count = ROW_COUNT;
  RETURN updated_count = 1;
END;
$function$;

DROP FUNCTION IF EXISTS shopcity_scheduler.fail_f7_work(text, text, timestamptz, text);

CREATE OR REPLACE FUNCTION shopcity_scheduler.fail_f7_work(
  p_tenant_id TEXT,
  p_lease_token TEXT,
  p_now TIMESTAMPTZ,
  p_failure_category TEXT
)
RETURNS TABLE (recorded BOOLEAN, retry_count INTEGER, next_attempt_at TIMESTAMP(3))
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  updated_count INTEGER;
  retry_seconds INTEGER;
  new_retry_count INTEGER;
  actual_next_attempt TIMESTAMP(3);
BEGIN
  IF p_tenant_id IS NULL OR p_lease_token IS NULL
     OR p_now IS NULL OR p_failure_category IS NULL THEN
    RAISE EXCEPTION 'Invalid F7 failure inputs';
  END IF;

  SELECT LEAST(
    30 * power(2::numeric, LEAST(work."consecutiveFailures", 6)),
    1800
  )::INTEGER
  INTO retry_seconds
  FROM public."ReportMaterializationWork" AS work
  WHERE work."tenantId" = p_tenant_id
    AND work."leaseToken" = p_lease_token;

  IF retry_seconds IS NULL THEN
    RETURN QUERY SELECT FALSE, 0, NULL::TIMESTAMP(3);
    RETURN;
  END IF;

  UPDATE public."ReportMaterializationWork" AS work
  SET "consecutiveFailures" = LEAST(work."consecutiveFailures" + 1, 30),
      "lastFailureCategory" = left(p_failure_category, 80),
      "nextAttemptAt" = CASE
        WHEN work."nextAttemptAt" IS NULL THEN
          (p_now + (retry_seconds * interval '1 second')) AT TIME ZONE 'UTC'
        ELSE LEAST(
          work."nextAttemptAt",
          (p_now + (retry_seconds * interval '1 second')) AT TIME ZONE 'UTC'
        )
      END,
      "leaseToken" = NULL,
      "leaseExpiresAt" = NULL,
      "updatedAt" = clock_timestamp() AT TIME ZONE 'UTC'
  WHERE work."tenantId" = p_tenant_id
    AND work."leaseToken" = p_lease_token
  RETURNING work."consecutiveFailures", work."nextAttemptAt"
  INTO new_retry_count, actual_next_attempt;

  GET DIAGNOSTICS updated_count = ROW_COUNT;
  RETURN QUERY SELECT updated_count = 1, COALESCE(new_retry_count, 0), actual_next_attempt;
END;
$function$;

CREATE TABLE shopcity_scheduler.report_materialization_recovery_audit (
  "id" BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "requestedBy" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "requestedAt" TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON shopcity_scheduler.report_materialization_recovery_audit FROM PUBLIC;

CREATE OR REPLACE FUNCTION shopcity_scheduler.prevent_report_recovery_audit_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
  RAISE EXCEPTION 'F7 recovery audit is append-only';
END;
$function$;

CREATE TRIGGER report_recovery_audit_no_update_delete
BEFORE UPDATE OR DELETE ON shopcity_scheduler.report_materialization_recovery_audit
FOR EACH ROW
EXECUTE FUNCTION shopcity_scheduler.prevent_report_recovery_audit_mutation();
CREATE TRIGGER report_recovery_audit_no_truncate
BEFORE TRUNCATE ON shopcity_scheduler.report_materialization_recovery_audit
FOR EACH STATEMENT
EXECUTE FUNCTION shopcity_scheduler.prevent_report_recovery_audit_mutation();

CREATE OR REPLACE FUNCTION shopcity_scheduler.requeue_f7_work(
  p_tenant_id TEXT,
  p_reason TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  updated_count INTEGER;
BEGIN
  IF p_tenant_id IS NULL OR p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'F7 manual retry requires tenant and non-empty reason';
  END IF;

  UPDATE public."ReportMaterializationWork" AS work
  SET "nextAttemptAt" = clock_timestamp() AT TIME ZONE 'UTC',
      "nextReconciliationAt" = LEAST(
        work."nextReconciliationAt", clock_timestamp() AT TIME ZONE 'UTC'
      ),
      "leaseToken" = NULL,
      "leaseExpiresAt" = NULL,
      "updatedAt" = clock_timestamp() AT TIME ZONE 'UTC'
  WHERE work."tenantId" = p_tenant_id
    AND (
      work."leaseToken" IS NULL
      OR work."leaseExpiresAt" <= clock_timestamp() AT TIME ZONE 'UTC'
    );

  GET DIAGNOSTICS updated_count = ROW_COUNT;
  IF updated_count = 1 THEN
    INSERT INTO shopcity_scheduler.report_materialization_recovery_audit
      ("tenantId", "requestedBy", "reason")
    VALUES (p_tenant_id, session_user, left(btrim(p_reason), 256));
  END IF;
  RETURN updated_count = 1;
END;
$function$;

REVOKE ALL ON public."ReportMaterializationWork" FROM PUBLIC;
REVOKE ALL ON shopcity_scheduler.report_materialization_invalidation FROM PUBLIC;
REVOKE ALL ON FUNCTION shopcity_scheduler.queue_report_invalidation_statement() FROM PUBLIC;
REVOKE ALL ON FUNCTION shopcity_scheduler.queue_report_invalidation_nested() FROM PUBLIC;
REVOKE ALL ON FUNCTION shopcity_scheduler.apply_report_invalidation_at_commit() FROM PUBLIC;
REVOKE ALL ON FUNCTION shopcity_scheduler.initialize_report_work_for_tenant() FROM PUBLIC;
REVOKE ALL ON FUNCTION shopcity_scheduler.f7_invalidation_coverage_complete() FROM PUBLIC;
REVOKE ALL ON FUNCTION shopcity_scheduler.f7_has_eligible_work(timestamptz, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION shopcity_scheduler.claim_f7_work(timestamptz, text, text, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION shopcity_scheduler.capture_f7_generation(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION shopcity_scheduler.acknowledge_f7_work(text, text, bigint, text, timestamptz, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION shopcity_scheduler.fail_f7_work(text, text, timestamptz, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION shopcity_scheduler.requeue_f7_work(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION shopcity_scheduler.prevent_report_recovery_audit_mutation() FROM PUBLIC;

DO $grants$
DECLARE
  role_name TEXT;
BEGIN
  FOREACH role_name IN ARRAY ARRAY[current_user::TEXT, 'postgres'] LOOP
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('GRANT USAGE ON SCHEMA shopcity_scheduler TO %I', role_name);
      EXECUTE format('GRANT EXECUTE ON FUNCTION shopcity_scheduler.f7_invalidation_coverage_complete() TO %I', role_name);
      EXECUTE format('GRANT EXECUTE ON FUNCTION shopcity_scheduler.f7_has_eligible_work(timestamptz, text) TO %I', role_name);
      EXECUTE format('GRANT EXECUTE ON FUNCTION shopcity_scheduler.claim_f7_work(timestamptz, text, text, integer) TO %I', role_name);
      EXECUTE format('GRANT EXECUTE ON FUNCTION shopcity_scheduler.capture_f7_generation(text, text) TO %I', role_name);
      EXECUTE format('GRANT EXECUTE ON FUNCTION shopcity_scheduler.acknowledge_f7_work(text, text, bigint, text, timestamptz, timestamptz) TO %I', role_name);
      EXECUTE format('GRANT EXECUTE ON FUNCTION shopcity_scheduler.fail_f7_work(text, text, timestamptz, text) TO %I', role_name);
      EXECUTE format('GRANT EXECUTE ON FUNCTION shopcity_scheduler.requeue_f7_work(text, text) TO %I', role_name);
    END IF;
  END LOOP;

  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON public."ReportMaterializationWork" FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON shopcity_scheduler.report_materialization_invalidation FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON shopcity_scheduler.report_materialization_recovery_audit FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON FUNCTION shopcity_scheduler.f7_invalidation_coverage_complete() FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON FUNCTION shopcity_scheduler.f7_has_eligible_work(timestamptz, text) FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON FUNCTION shopcity_scheduler.claim_f7_work(timestamptz, text, text, integer) FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON FUNCTION shopcity_scheduler.capture_f7_generation(text, text) FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON FUNCTION shopcity_scheduler.acknowledge_f7_work(text, text, bigint, text, timestamptz, timestamptz) FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON FUNCTION shopcity_scheduler.fail_f7_work(text, text, timestamptz, text) FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON FUNCTION shopcity_scheduler.requeue_f7_work(text, text) FROM %I', role_name);
    END IF;
  END LOOP;
END;
$grants$;
