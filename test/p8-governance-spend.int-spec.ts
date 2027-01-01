import { randomUUID } from 'node:crypto';
import {
  UserRole,
  WhatsAppPolicyScopeType,
  WhatsAppPolicyType,
} from '@prisma/client';
import type { AuthContext } from '../src/common/auth/session.types';
import { NotificationSubmissionService } from '../src/common/notifications/notification-submission.service';
import type { NotificationIntentIdentity } from '../src/common/notifications/notification-submission.service';
import { PrismaService } from '../src/database/prisma.service';
import { AuditService } from '../src/modules/audit/audit.service';
import { PrismaWhatsAppSpendLedgerGuard } from '../src/modules/notifications/whatsapp-spending.guard';
import { WhatsAppPolicyService } from '../src/modules/notifications/whatsapp-policy.service';
import { WhatsAppOperationsService } from '../src/modules/notifications/whatsapp-operations.service';
import { WhatsAppOperationsSignals } from '../src/modules/notifications/whatsapp-operations.signals';
import {
  InMemoryWhatsAppCapacityAlertSink,
  PrismaWhatsAppCapacityAlertStateStore,
  WhatsAppCapacityAlertCoordinator,
} from '../src/modules/notifications/whatsapp-capacity-alerts';
import {
  WhatsAppWebhookRequestError,
  WhatsAppWebhookService,
} from '../src/modules/notifications/whatsapp-webhook.service';
import type { WhatsAppWebhookIntegration } from '../src/modules/notifications/whatsapp-webhook.service';
import { WhatsAppWebhookReconciliationService } from '../src/modules/notifications/whatsapp-webhook-reconciliation.service';
import {
  getWhatsAppTemplateContentHash,
  getWhatsAppTemplateContract,
} from '../src/jobs/whatsapp.templates';
import { Prisma } from '@prisma/client';

const p9DatabaseUrl = process.env.SHOPCITY_P9_P8_DATABASE_URL;
const databaseUrl = p9DatabaseUrl ?? process.env.SHOPCITY_P8_DATABASE_URL;
const describeP8 = databaseUrl ? describe : describe.skip;
const isP9Target = p9DatabaseUrl !== undefined;
const expectedHost = isP9Target ? '172.28.254.2' : '127.0.0.1';
const expectedPort = isP9Target ? '5432' : '55987';
const expectedDatabase = isP9Target
  ? 'shopcity_p9_integrated'
  : 'shopcity_p8_test';
const expectedUser = 'p9p6b';
const notificationTypesSql = Prisma.sql`ARRAY[
  'earn-confirmed'::"NotificationType",
  'redemption-confirmed'::"NotificationType",
  'transaction-reversed'::"NotificationType",
  'balance-adjusted'::"NotificationType",
  'card-replaced'::"NotificationType",
  'credit-expiry-reminder-v1'::"NotificationType"
]`;

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
} {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function instrumentPrismaTransactions(
  delegate: PrismaService,
  options: {
    onBackendPid?: (pid: number) => void;
    wrapTransactionClient?: (
      client: Prisma.TransactionClient,
    ) => Prisma.TransactionClient;
  } = {},
): PrismaService {
  const instrumented = {
    $transaction: async <T>(
      work: (client: Prisma.TransactionClient) => Promise<T>,
      transactionOptions?: Parameters<PrismaService['$transaction']>[1],
    ): Promise<T> =>
      delegate.$transaction(async (client) => {
        const rows = await client.$queryRaw<Array<{ backendPid: number }>>`
            SELECT pg_backend_pid() AS "backendPid"
          `;
        const backendPid = rows[0]?.backendPid;
        if (!Number.isInteger(backendPid)) {
          throw new Error('Unable to capture synthetic transaction PID');
        }
        options.onBackendPid?.(backendPid);
        return work(options.wrapTransactionClient?.(client) ?? client);
      }, transactionOptions),
  };
  return instrumented as unknown as PrismaService;
}

function pauseAfterDispatchControlRead(
  transaction: Prisma.TransactionClient,
  reached: () => void,
  release: Promise<void>,
): Prisma.TransactionClient {
  let paused = false;
  return new Proxy(transaction, {
    get(target, property) {
      if (property === '$queryRaw') {
        const queryRaw = target.$queryRaw.bind(target) as (
          ...args: unknown[]
        ) => Promise<unknown>;
        return async (...args: unknown[]): Promise<unknown> => {
          const result = await queryRaw(...args);
          const query = args[0];
          const sql =
            typeof query === 'object' &&
            query !== null &&
            'sql' in query &&
            typeof query.sql === 'string'
              ? query.sql
              : Array.isArray(query)
                ? query.join('?')
                : '';
          if (
            !paused &&
            sql.includes('"WhatsAppDispatchControl"') &&
            sql.includes('FOR UPDATE')
          ) {
            paused = true;
            reached();
            await release;
          }
          return result;
        };
      }
      return Reflect.get(target, property, target) as unknown;
    },
  });
}

async function waitForPostgresLockWait(
  backendPid: number,
  expectedBlockerPid: number,
  timeoutMs = 10_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const rows = await prisma.$queryRaw<
      Array<{ waitEventType: string | null; blockingPids: number[] }>
    >`
      SELECT wait_event_type AS "waitEventType",
        pg_blocking_pids(${backendPid}::integer) AS "blockingPids"
      FROM pg_stat_activity
      WHERE pid = ${backendPid}
    `;
    const wait = rows[0];
    if (
      wait?.waitEventType === 'Lock' &&
      wait.blockingPids.includes(expectedBlockerPid)
    ) {
      return;
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(
    `PostgreSQL backend ${backendPid} did not wait on expected blocker ${expectedBlockerPid}`,
  );
}

type Fixture = Readonly<{
  tenantId: string;
  adminId: string;
  customerId: string;
  integrationId: string;
  templateBindingId: string;
  messages: readonly {
    messageId: string;
    routeId: string;
    identity: NotificationIntentIdentity;
  }[];
}>;

let prisma: PrismaService;
let policyService: WhatsAppPolicyService;
let spendGuard: PrismaWhatsAppSpendLedgerGuard;
let previousDatabaseUrl: string | undefined;
let previousTemplateMaxAge: string | undefined;

describeP8(
  'P8 policy provenance and durable spend ledger (task-owned PostgreSQL)',
  () => {
    beforeAll(async () => {
      if (!databaseUrl)
        throw new Error('P8 task-owned database URL is required');
      const parsed = new URL(databaseUrl);
      const queryParameters = [...parsed.searchParams.keys()];
      const isAuthorizedP9Target =
        isP9Target &&
        p9DatabaseUrl === databaseUrl &&
        parsed.protocol === 'postgresql:' &&
        parsed.hostname === expectedHost &&
        parsed.port === expectedPort &&
        parsed.pathname === `/${expectedDatabase}` &&
        parsed.username === expectedUser &&
        parsed.password.length > 0 &&
        queryParameters.length === 1 &&
        queryParameters[0] === 'schema' &&
        parsed.searchParams.get('schema') === 'public';
      const isLegacyP8Target =
        !isP9Target &&
        parsed.protocol === 'postgresql:' &&
        parsed.hostname === expectedHost &&
        parsed.port === expectedPort &&
        parsed.pathname === `/${expectedDatabase}` &&
        parsed.username === 'shopcity_p8' &&
        parsed.password === '';
      if (!isAuthorizedP9Target && !isLegacyP8Target) {
        throw new Error('P8 tests require an exact task-owned database');
      }
      previousDatabaseUrl = process.env.DATABASE_URL;
      previousTemplateMaxAge = process.env.WHATSAPP_TEMPLATE_STATUS_MAX_AGE_MS;
      process.env.DATABASE_URL = databaseUrl;
      process.env.WHATSAPP_TEMPLATE_STATUS_MAX_AGE_MS = '3600000';
      prisma = new PrismaService();
      await prisma.$connect();
      const identity = await prisma.$queryRaw<
        Array<{
          databaseName: string;
          databaseUser: string;
          serverAddress: string | null;
          isStandby: boolean;
        }>
      >`
      SELECT current_database() AS "databaseName",
        current_user AS "databaseUser",
        host(inet_server_addr()) AS "serverAddress",
        pg_is_in_recovery() AS "isStandby"
    `;
      const identityMatches = isAuthorizedP9Target
        ? identity[0]?.databaseName === expectedDatabase &&
          identity[0]?.databaseUser === expectedUser &&
          identity[0]?.serverAddress === expectedHost &&
          identity[0]?.isStandby === false
        : identity[0]?.databaseName === expectedDatabase &&
          identity[0]?.databaseUser === 'shopcity_p8';
      if (!identityMatches) {
        throw new Error('P8 database identity guard failed');
      }
      const migration = await prisma.$queryRaw<Array<{ applied: boolean }>>`
      SELECT EXISTS (
        SELECT 1 FROM "_prisma_migrations"
        WHERE "migration_name" = '20261222060000_p8_governance_spend_controls'
          AND "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL
      ) AS "applied"
    `;
      if (!migration[0]?.applied)
        throw new Error('P8 migration is not applied');
      const capacityStateMigration = await prisma.$queryRaw<
        Array<{ applied: boolean }>
      >`
        SELECT EXISTS (
          SELECT 1 FROM "_prisma_migrations"
          WHERE "migration_name" = '20261224150000_p8_webhook_capacity_state'
            AND "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL
        ) AS "applied"
      `;
      if (!capacityStateMigration[0]?.applied) {
        throw new Error('P8 capacity-state migration is not applied');
      }
      const audit = new AuditService(prisma);
      policyService = new WhatsAppPolicyService(prisma, audit);
      spendGuard = new PrismaWhatsAppSpendLedgerGuard(
        prisma,
        policyService,
        audit,
      );
    });

    afterAll(async () => {
      await prisma?.$disconnect();
      if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = previousDatabaseUrl;
      if (previousTemplateMaxAge === undefined) {
        delete process.env.WHATSAPP_TEMPLATE_STATUS_MAX_AGE_MS;
      } else {
        process.env.WHATSAPP_TEMPLATE_STATUS_MAX_AGE_MS =
          previousTemplateMaxAge;
      }
    });

    it('requires a database approver grant and keeps policy/audit history tenant-scoped', async () => {
      const fixture = await createFixture(1);
      const previousOperatorIds =
        process.env.WHATSAPP_OPERATIONS_OPERATOR_USER_IDS;
      process.env.WHATSAPP_OPERATIONS_OPERATOR_USER_IDS = fixture.adminId;
      try {
        await expect(
          policyService.assertOperator(context(fixture)),
        ).rejects.toMatchObject({ status: 403 });
      } finally {
        if (previousOperatorIds === undefined)
          delete process.env.WHATSAPP_OPERATIONS_OPERATOR_USER_IDS;
        else
          process.env.WHATSAPP_OPERATIONS_OPERATOR_USER_IDS =
            previousOperatorIds;
      }
      await createSpendApprover(fixture);
      const approval = await policyService.approve(context(fixture), {
        policyType: WhatsAppPolicyType.SPEND,
        scopeType: WhatsAppPolicyScopeType.TENANT,
        version: 'spend-v1',
        policyDocument: spendDocument('300'),
        sourceReference: 'synthetic:P8-finance-record-1',
        reasonCode: 'SYNTHETIC_TEST_APPROVAL',
        expectedCurrentVersion: null,
      });
      const history = await policyService.history(
        context(fixture),
        WhatsAppPolicyType.SPEND,
      );
      expect(approval.status).toBe('APPROVED');
      expect(history.policies).toHaveLength(1);
      expect(history.policies[0]?.effectiveStatus).toBe('APPROVED');
      expect(history.policies[0]?.decisionEvents[0]).toMatchObject({
        status: 'APPROVED',
        approverUserId: fixture.adminId,
        sourceReference: 'synthetic:P8-finance-record-1',
        auditCorrelation: { status: 'CORRELATED' },
      });
      const approvalEvent =
        await prisma.whatsAppPolicyApprovalEvent.findFirstOrThrow({
          where: { policyId: approval.policyId, status: 'APPROVED' },
          select: { id: true },
        });
      await expect(
        prisma.whatsAppPolicyApprovalEvent.update({
          where: { id: approvalEvent.id },
          data: { reasonCode: 'tampered' },
        }),
      ).rejects.toThrow();

      const otherTenant = await createTenantOnly();
      await expect(
        policyService.history(context(otherTenant), WhatsAppPolicyType.SPEND),
      ).rejects.toMatchObject({ status: 403 });
      const revised = await policyService.approve(context(fixture), {
        policyType: WhatsAppPolicyType.SPEND,
        scopeType: WhatsAppPolicyScopeType.TENANT,
        version: 'spend-v2',
        policyDocument: spendDocument('300'),
        sourceReference: 'synthetic:P8-owner-review-2',
        reasonCode: 'SYNTHETIC_TEST_APPROVAL_2',
        expectedCurrentVersion: 'spend-v1',
      });
      expect(revised.status).toBe('APPROVED');
      const superseded = await policyService.history(
        context(fixture),
        WhatsAppPolicyType.SPEND,
      );
      expect(
        superseded.policies.find((policy) => policy.version === 'spend-v1')
          ?.effectiveStatus,
      ).toBe('SUPERSEDED');
      await expect(
        policyService.revoke(context(fixture), revised.policyId, {
          expectedRevision: 1,
          sourceReference: 'synthetic:P8-revocation-record',
          reasonCode: 'SYNTHETIC_TEST_REVOCATION',
        }),
      ).resolves.toMatchObject({ status: 'REVOKED', revision: 2 });
      await expect(
        policyService.getEffectivePolicyForTenant(
          WhatsAppPolicyType.SPEND,
          fixture.tenantId,
        ),
      ).resolves.toBeNull();
      const revoked = await policyService.history(
        context(fixture),
        WhatsAppPolicyType.SPEND,
      );
      expect(
        revoked.policies.find((policy) => policy.version === 'spend-v2')
          ?.effectiveStatus,
      ).toBe('REVOKED');
    });

    it('uses persisted tenant thresholds for capacity alerts without blocking webhook work', async () => {
      const fixture = await createFixture(0);
      await createSpendApprover(fixture);
      await policyService.approve(context(fixture), {
        policyType: WhatsAppPolicyType.CAPACITY,
        scopeType: WhatsAppPolicyScopeType.TENANT,
        version: 'capacity-v1',
        policyDocument: { warningPercent: 50, criticalPercent: 80 },
        sourceReference: 'synthetic:P8-capacity-record',
        reasonCode: 'SYNTHETIC_TEST_APPROVAL',
        expectedCurrentVersion: null,
      });
      await prisma.whatsAppWebhookInbox.createMany({
        data: Array.from({ length: 3 }, () => ({
          id: randomUUID(),
          tenantId: fixture.tenantId,
          integrationId: fixture.integrationId,
          deduplicationKey: `synthetic-capacity-${randomUUID()}`,
          normalizedStatus: 'DELIVERED',
          authenticated: true,
          processingState: 'PENDING',
        })),
      });
      const sink = new InMemoryWhatsAppCapacityAlertSink();
      const stateStore = new PrismaWhatsAppCapacityAlertStateStore(prisma);
      const signals = new WhatsAppOperationsSignals();
      const alerts = new WhatsAppCapacityAlertCoordinator(
        stateStore,
        sink,
        signals,
      );
      const webhook = new WhatsAppWebhookService(
        prisma,
        { resolveSecret: () => Promise.resolve(null) },
        {
          rateLimit: null,
          rateWindowMs: null,
          maxConcurrentRequests: null,
          concurrencyLeaseMs: null,
          maxPendingPerIntegration: 5,
          maxRetainedInboxRowsPerIntegration: 10,
          workerBatchSize: null,
        },
        signals,
        policyService,
        alerts,
      );
      const integrationRow =
        await prisma.whatsAppTenantIntegration.findUniqueOrThrow({
          where: { id: fixture.integrationId },
          select: {
            wabaId: true,
            phoneNumberId: true,
            appSecretReference: true,
            verificationTokenReference: true,
          },
        });
      const integration = {
        id: fixture.integrationId,
        tenantId: fixture.tenantId,
        ...integrationRow,
      };
      const observeCapacity = (
        webhook as unknown as {
          emitCapacityAlert: (scope: typeof integration) => Promise<void>;
        }
      ).emitCapacityAlert.bind(webhook);

      await observeCapacity(integration);
      await observeCapacity(integration);
      expect(sink.alerts.map((alert) => alert.state)).toEqual(['WARNING']);
      await prisma.whatsAppWebhookInbox.create({
        data: {
          id: randomUUID(),
          tenantId: fixture.tenantId,
          integrationId: fixture.integrationId,
          deduplicationKey: `synthetic-capacity-${randomUUID()}`,
          normalizedStatus: 'READ',
          authenticated: true,
          processingState: 'PENDING',
        },
      });
      await observeCapacity(integration);
      await observeCapacity(integration);
      expect(sink.alerts.map((alert) => alert.state)).toEqual([
        'WARNING',
        'CRITICAL',
      ]);
      await prisma.whatsAppWebhookInbox.updateMany({
        where: {
          tenantId: fixture.tenantId,
          integrationId: fixture.integrationId,
        },
        data: { processingState: 'PROCESSED' },
      });
      await observeCapacity(integration);
      await observeCapacity(integration);
      expect(sink.alerts.map((alert) => alert.state)).toEqual([
        'WARNING',
        'CRITICAL',
        'NORMAL',
      ]);
      expect(signals.snapshot().counters['webhook.alert_log_written']).toBe(3);

      const failingAlerts = new WhatsAppCapacityAlertCoordinator(
        stateStore,
        {
          publish: () =>
            Promise.reject(new Error('synthetic alert-sink outage')),
        },
        signals,
      );
      const ingressWithFailingSink = new WhatsAppWebhookService(
        prisma,
        { resolveSecret: () => Promise.resolve(null) },
        {
          rateLimit: null,
          rateWindowMs: null,
          maxConcurrentRequests: null,
          concurrencyLeaseMs: null,
          maxPendingPerIntegration: 5,
          maxRetainedInboxRowsPerIntegration: 10,
          workerBatchSize: null,
        },
        signals,
        policyService,
        failingAlerts,
      );
      const payload = {
        object: 'whatsapp_business_account',
        entry: [
          {
            id: integration.wabaId,
            changes: [
              {
                field: 'messages',
                value: {
                  messaging_product: 'whatsapp',
                  metadata: { phone_number_id: integration.phoneNumberId },
                  statuses: [
                    {
                      id: 'wamid.synthetic-alert-sink-outage',
                      status: 'delivered',
                      timestamp: '1797897600',
                    },
                  ],
                },
              },
            ],
          },
        ],
      };
      await expect(
        ingressWithFailingSink.acceptAuthenticatedPayload(
          integration,
          payload,
          Buffer.from(JSON.stringify(payload)),
        ),
      ).resolves.toMatchObject({ persisted: 1 });
      expect(signals.snapshot().counters['webhook.alert_log_failed']).toBe(1);
      expect(
        await prisma.whatsAppWebhookInbox.count({
          where: {
            tenantId: fixture.tenantId,
            integrationId: fixture.integrationId,
            processingState: 'PENDING',
          },
        }),
      ).toBe(1);
    });

    it('serializes capacity transitions across stores and preserves generation after restart', async () => {
      const fixture = await createFixture(0);
      const input = {
        tenantId: fixture.tenantId,
        integrationId: fixture.integrationId,
        policyVersion: 'capacity-concurrency-v1',
        state: 'WARNING' as const,
        pendingCount: 85,
        retainedCount: 200,
        pendingLimit: 100,
        retainedLimit: 500,
        pendingPercent: 85,
        retainedPercent: 40,
      };
      const firstStore = new PrismaWhatsAppCapacityAlertStateStore(prisma);
      const secondStore = new PrismaWhatsAppCapacityAlertStateStore(prisma);

      const transitions = await Promise.all([
        firstStore.observe(input),
        secondStore.observe(input),
      ]);

      expect(transitions.filter(Boolean)).toHaveLength(1);
      expect(transitions.find(Boolean)?.idempotencyKey).toBe(
        `whatsapp-capacity:${fixture.tenantId}:${fixture.integrationId}:1:WARNING`,
      );
      const persisted =
        await prisma.whatsAppCapacityAlertState.findUniqueOrThrow({
          where: {
            tenantId_integrationId: {
              tenantId: fixture.tenantId,
              integrationId: fixture.integrationId,
            },
          },
        });
      expect(persisted).toMatchObject({
        state: 'WARNING',
        policyVersion: 'capacity-concurrency-v1',
        generation: 1,
        pendingCount: 85,
        retainedCount: 200,
        pendingLimit: 100,
        retainedLimit: 500,
      });

      const restartedStore = new PrismaWhatsAppCapacityAlertStateStore(prisma);
      await expect(restartedStore.observe(input)).resolves.toBeNull();
      await expect(
        restartedStore.observe({
          ...input,
          state: 'NORMAL',
          pendingCount: 0,
          retainedCount: 0,
          pendingPercent: 0,
          retainedPercent: 0,
        }),
      ).resolves.toMatchObject({
        state: 'NORMAL',
        idempotencyKey: `whatsapp-capacity:${fixture.tenantId}:${fixture.integrationId}:2:NORMAL`,
      });
    });

    it('preserves duplicate acknowledgement and rejects distinct webhook evidence at capacity', async () => {
      const fixture = await createFixture(0);
      const integrationRow =
        await prisma.whatsAppTenantIntegration.findUniqueOrThrow({
          where: { id: fixture.integrationId },
          select: {
            wabaId: true,
            phoneNumberId: true,
            appSecretReference: true,
            verificationTokenReference: true,
          },
        });
      const integration = {
        id: fixture.integrationId,
        tenantId: fixture.tenantId,
        ...integrationRow,
      };
      const signals = new WhatsAppOperationsSignals();
      const webhook = new WhatsAppWebhookService(
        prisma,
        { resolveSecret: () => Promise.resolve(null) },
        {
          rateLimit: null,
          rateWindowMs: null,
          maxConcurrentRequests: 1,
          concurrencyLeaseMs: null,
          maxPendingPerIntegration: 1,
          maxRetainedInboxRowsPerIntegration: 1,
          workerBatchSize: 1,
        },
        signals,
      );
      const payload = (providerMessageId: string) => ({
        object: 'whatsapp_business_account',
        entry: [
          {
            id: integration.wabaId,
            changes: [
              {
                field: 'messages',
                value: {
                  messaging_product: 'whatsapp',
                  metadata: { phone_number_id: integration.phoneNumberId },
                  statuses: [
                    {
                      id: providerMessageId,
                      status: 'delivered',
                      timestamp: '1797897600',
                    },
                  ],
                },
              },
            ],
          },
        ],
      });
      const first = payload('wamid.synthetic-capacity-1');
      const firstRaw = Buffer.from(JSON.stringify(first));
      await expect(
        webhook.acceptAuthenticatedPayload(integration, first, firstRaw),
      ).resolves.toMatchObject({ persisted: 1 });
      await expect(
        webhook.acceptAuthenticatedPayload(integration, first, firstRaw),
      ).resolves.toMatchObject({ persisted: 0 });
      const distinct = payload('wamid.synthetic-capacity-2');
      await expect(
        webhook.acceptAuthenticatedPayload(
          integration,
          distinct,
          Buffer.from(JSON.stringify(distinct)),
        ),
      ).rejects.toBeInstanceOf(WhatsAppWebhookRequestError);
      expect(
        await prisma.whatsAppWebhookInbox.count({
          where: { tenantId: fixture.tenantId },
        }),
      ).toBe(1);
      expect(
        signals.snapshot().counters['webhook.pending_capacity_rejected'],
      ).toBe(1);
    });

    it('denies unapproved operators and cross-tenant dispatch-control changes', async () => {
      const unauthorized = await createFixture(0);
      const operations = new WhatsAppOperationsService(
        prisma,
        { get: jest.fn().mockReturnValue(false) } as never,
        new AuditService(prisma),
        new WhatsAppOperationsSignals(),
        policyService,
      );
      await expect(
        operations.updateDispatchControl(
          context(unauthorized),
          unauthorized.integrationId,
          {
            enabled: false,
            expectedRevision: 0,
            reasonCode: 'EMERGENCY_ACTION',
          },
        ),
      ).rejects.toMatchObject({ status: 403 });
      await expect(
        prisma.whatsAppDispatchControl.findUniqueOrThrow({
          where: {
            tenantId_integrationId: {
              tenantId: unauthorized.tenantId,
              integrationId: unauthorized.integrationId,
            },
          },
        }),
      ).resolves.toMatchObject({ enabled: true });
      await expect(
        prisma.whatsAppDispatchControlEvent.count({
          where: { tenantId: unauthorized.tenantId },
        }),
      ).resolves.toBe(0);

      const authorized = await createFixture(0);
      await createSpendApprover(authorized);
      const foreign = await createFixture(0);
      await expect(
        operations.updateDispatchControl(
          context(authorized),
          foreign.integrationId,
          {
            enabled: false,
            expectedRevision: 0,
            reasonCode: 'EMERGENCY_ACTION',
          },
        ),
      ).rejects.toMatchObject({ status: 404 });
      await expect(
        prisma.whatsAppDispatchControl.findUniqueOrThrow({
          where: {
            tenantId_integrationId: {
              tenantId: foreign.tenantId,
              integrationId: foreign.integrationId,
            },
          },
        }),
      ).resolves.toMatchObject({ enabled: true });
      await expect(
        prisma.whatsAppDispatchControlEvent.count({
          where: { tenantId: foreign.tenantId },
        }),
      ).resolves.toBe(0);
    });

    it('commits control state, immutable event and matching audit correlation atomically', async () => {
      const fixture = await createFixture(0);
      await createSpendApprover(fixture);
      const audit = new AuditService(prisma);
      const operations = new WhatsAppOperationsService(
        prisma,
        { get: jest.fn().mockReturnValue(false) } as never,
        audit,
        new WhatsAppOperationsSignals(),
        policyService,
      );

      const changed = await operations.updateDispatchControl(
        context(fixture),
        fixture.integrationId,
        {
          enabled: false,
          expectedRevision: 0,
          reasonCode: 'CAPACITY_CONTAINMENT',
        },
      );
      expect(changed).toMatchObject({
        changed: true,
        enabled: false,
        revision: 1,
      });
      const history = await operations.controlHistory(
        context(fixture),
        fixture.integrationId,
      );
      expect(typeof history.control.id).toBe('string');
      expect(history.control.enabled).toBe(false);
      expect(history.events).toHaveLength(1);
      expect(history.events[0]?.auditTransition).toMatchObject({
        controlEventId: history.events[0]?.id,
        actorId: fixture.adminId,
        previousEnabled: true,
        nextEnabled: false,
        revision: 1,
        reasonCode: 'CAPACITY_CONTAINMENT',
      });
      await expect(
        operations.updateDispatchControl(
          context(fixture),
          fixture.integrationId,
          {
            enabled: true,
            expectedRevision: 0,
            reasonCode: 'CAPACITY_CONTAINMENT',
          },
        ),
      ).rejects.toMatchObject({ status: 409 });
      await expect(
        operations.updateDispatchControl(
          context(fixture),
          fixture.integrationId,
          {
            enabled: false,
            expectedRevision: 0,
            reasonCode: 'CAPACITY_CONTAINMENT',
          },
        ),
      ).resolves.toMatchObject({ changed: false, enabled: false });
    });

    it('commits emergency disable before P6 authorization and releases the pre-submit reservation', async () => {
      const fixture = await createFixture(1);
      await createSpendApprover(fixture);
      const message = fixture.messages[0];
      if (!message) throw new Error('missing synthetic message');
      const ownerId = randomUUID();
      const submission = new NotificationSubmissionService(prisma);
      const reserved = await submission.reserve(
        message.identity,
        'WHATSAPP',
        ownerId,
        120_000,
      );
      if (reserved.status !== 'RESERVED')
        throw new Error('synthetic reserve failed');

      const auditEntered = deferred<void>();
      const releaseAudit = deferred<void>();
      const controlPid = deferred<number>();
      const realAudit = new AuditService(prisma);
      const blockingAudit = {
        recordWithClient: async (
          client: Parameters<AuditService['recordWithClient']>[0],
          input: Parameters<AuditService['recordWithClient']>[1],
        ) => {
          auditEntered.resolve(undefined);
          await releaseAudit.promise;
          return realAudit.recordWithClient(client, input);
        },
      } as unknown as AuditService;
      const operations = new WhatsAppOperationsService(
        instrumentPrismaTransactions(prisma, {
          onBackendPid: (pid) => controlPid.resolve(pid),
        }),
        { get: jest.fn().mockReturnValue(false) } as never,
        blockingAudit,
        new WhatsAppOperationsSignals(),
        policyService,
      );
      const disabledPromise = operations.updateDispatchControl(
        context(fixture),
        fixture.integrationId,
        {
          enabled: false,
          expectedRevision: 0,
          reasonCode: 'EMERGENCY_ACTION',
        },
      );
      let startedPromise:
        | ReturnType<NotificationSubmissionService['beginSubmission']>
        | undefined;
      try {
        await auditEntered.promise;
        const submissionPid = deferred<number>();
        const serializedSubmission = new NotificationSubmissionService(
          instrumentPrismaTransactions(prisma, {
            onBackendPid: (pid) => submissionPid.resolve(pid),
          }),
        );
        startedPromise = serializedSubmission.beginSubmission(
          message.identity,
          ownerId,
          reserved.token,
          reserved.fence,
        );
        await waitForPostgresLockWait(
          await submissionPid.promise,
          await controlPid.promise,
        );
        releaseAudit.resolve(undefined);
        const [disabled, started] = await Promise.all([
          disabledPromise,
          startedPromise,
        ]);
        expect(disabled).toMatchObject({ changed: true, enabled: false });
        expect(started).toMatchObject({
          status: 'DENIED',
          reason: 'WHATSAPP_DISPATCH_DISABLED',
        });

        const persistedMessage = await prisma.whatsAppMessage.findUniqueOrThrow(
          { where: { id: message.messageId } },
        );
        const route =
          await prisma.notificationRoutingDecision.findUniqueOrThrow({
            where: { id: persistedMessage.routingDecisionId },
          });
        expect(persistedMessage.submissionState).toBe('NEVER_SUBMITTED');
        expect(persistedMessage.reservationState).toBe('NONE');
        expect(route.submissionState).toBe('NEVER_SUBMITTED');
        expect(route.reservationState).toBe('NONE');
        expect(route.reservationOwnerId).toBeNull();
        expect(route.reservationTokenHash).toBeNull();
        expect(route.reservationExpiresAt).toBeNull();
        expect(route.reservationFence).toBe(reserved.fence);
        expect(route.reconciliationRequired).toBe(false);
        expect(
          (
            await operations.controlHistory(
              context(fixture),
              fixture.integrationId,
            )
          ).control,
        ).toMatchObject({ enabled: false });
      } finally {
        releaseAudit.resolve(undefined);
        await Promise.allSettled([
          disabledPromise,
          ...(startedPromise ? [startedPromise] : []),
        ]);
      }
    });

    it('commits P6 authorization before emergency disable and preserves in-flight reconciliation state', async () => {
      const fixture = await createFixture(2);
      await createSpendApprover(fixture);
      const [inFlightMessage, queuedMessage] = fixture.messages;
      if (!inFlightMessage || !queuedMessage)
        throw new Error('missing synthetic messages');
      const submission = new NotificationSubmissionService(prisma);
      const inFlightOwnerId = randomUUID();
      const queuedOwnerId = randomUUID();
      const inFlightReservation = await submission.reserve(
        inFlightMessage.identity,
        'WHATSAPP',
        inFlightOwnerId,
        120_000,
      );
      const queuedReservation = await submission.reserve(
        queuedMessage.identity,
        'WHATSAPP',
        queuedOwnerId,
        120_000,
      );
      if (
        inFlightReservation.status !== 'RESERVED' ||
        queuedReservation.status !== 'RESERVED'
      ) {
        throw new Error('synthetic reserve failed');
      }

      const controlRead = deferred<void>();
      const releaseSubmission = deferred<void>();
      const submissionPid = deferred<number>();
      const serializedSubmission = new NotificationSubmissionService(
        instrumentPrismaTransactions(prisma, {
          onBackendPid: (pid) => submissionPid.resolve(pid),
          wrapTransactionClient: (client) =>
            pauseAfterDispatchControlRead(
              client,
              () => controlRead.resolve(undefined),
              releaseSubmission.promise,
            ),
        }),
      );
      const startedPromise = serializedSubmission.beginSubmission(
        inFlightMessage.identity,
        inFlightOwnerId,
        inFlightReservation.token,
        inFlightReservation.fence,
      );
      try {
        await controlRead.promise;
        const controlPid = deferred<number>();
        const operations = new WhatsAppOperationsService(
          instrumentPrismaTransactions(prisma, {
            onBackendPid: (pid) => controlPid.resolve(pid),
          }),
          { get: jest.fn().mockReturnValue(false) } as never,
          new AuditService(prisma),
          new WhatsAppOperationsSignals(),
          policyService,
        );
        const disabledPromise = operations.updateDispatchControl(
          context(fixture),
          fixture.integrationId,
          {
            enabled: false,
            expectedRevision: 0,
            reasonCode: 'EMERGENCY_ACTION',
          },
        );
        await waitForPostgresLockWait(
          await controlPid.promise,
          await submissionPid.promise,
        );
        releaseSubmission.resolve(undefined);
        const [started, disabled] = await Promise.all([
          startedPromise,
          disabledPromise,
        ]);
        expect(started.status).toBe('SUBMISSION_STARTED');
        expect(disabled).toMatchObject({ changed: true, enabled: false });

        const persistedMessage = await prisma.whatsAppMessage.findUniqueOrThrow(
          { where: { id: inFlightMessage.messageId } },
        );
        const inFlightRoute =
          await prisma.notificationRoutingDecision.findUniqueOrThrow({
            where: { id: persistedMessage.routingDecisionId },
          });
        expect(persistedMessage.submissionState).toBe('IN_FLIGHT');
        expect(persistedMessage.reservationState).toBe('ACTIVE');
        expect(inFlightRoute.submissionState).toBe('IN_FLIGHT');
        expect(inFlightRoute.reservationState).toBe('ACTIVE');
        expect(inFlightRoute.reservationOwnerId).toBe(inFlightOwnerId);
        expect(inFlightRoute.reservationFence).toBe(inFlightReservation.fence);
        expect(inFlightRoute.reconciliationRequired).toBe(false);

        const denied = await submission.beginSubmission(
          queuedMessage.identity,
          queuedOwnerId,
          queuedReservation.token,
          queuedReservation.fence,
        );
        expect(denied).toMatchObject({
          status: 'DENIED',
          reason: 'WHATSAPP_DISPATCH_DISABLED',
        });
        const queuedPersistedMessage =
          await prisma.whatsAppMessage.findUniqueOrThrow({
            where: { id: queuedMessage.messageId },
          });
        const queuedRoute =
          await prisma.notificationRoutingDecision.findUniqueOrThrow({
            where: { id: queuedPersistedMessage.routingDecisionId },
          });
        expect(queuedPersistedMessage.submissionState).toBe('NEVER_SUBMITTED');
        expect(queuedPersistedMessage.reservationState).toBe('NONE');
        expect(queuedRoute.reservationState).toBe('NONE');
        expect(queuedRoute.reservationOwnerId).toBeNull();
        expect(queuedRoute.reservationTokenHash).toBeNull();
        expect(queuedRoute.reservationExpiresAt).toBeNull();
        expect(queuedRoute.reservationFence).toBe(queuedReservation.fence);
        expect(queuedRoute.reconciliationRequired).toBe(false);
        expect(
          (
            await operations.controlHistory(
              context(fixture),
              fixture.integrationId,
            )
          ).control,
        ).toMatchObject({ enabled: false });
      } finally {
        releaseSubmission.resolve(undefined);
        await Promise.allSettled([startedPromise]);
      }
    });

    it('preserves accepted and ambiguous outcomes when dispatch is disabled', async () => {
      const fixture = await createFixture(2);
      await createSpendApprover(fixture);
      const [acceptedMessage, ambiguousMessage] = fixture.messages;
      if (!acceptedMessage || !ambiguousMessage)
        throw new Error('missing synthetic messages');
      const submission = new NotificationSubmissionService(prisma);
      const acceptedOwnerId = randomUUID();
      const ambiguousOwnerId = randomUUID();
      const acceptedReservation = await submission.reserve(
        acceptedMessage.identity,
        'WHATSAPP',
        acceptedOwnerId,
        120_000,
      );
      const ambiguousReservation = await submission.reserve(
        ambiguousMessage.identity,
        'WHATSAPP',
        ambiguousOwnerId,
        120_000,
      );
      if (
        acceptedReservation.status !== 'RESERVED' ||
        ambiguousReservation.status !== 'RESERVED'
      ) {
        throw new Error('synthetic reserve failed');
      }
      const acceptedStart = await submission.beginSubmission(
        acceptedMessage.identity,
        acceptedOwnerId,
        acceptedReservation.token,
        acceptedReservation.fence,
      );
      const ambiguousStart = await submission.beginSubmission(
        ambiguousMessage.identity,
        ambiguousOwnerId,
        ambiguousReservation.token,
        ambiguousReservation.fence,
      );
      expect(acceptedStart.status).toBe('SUBMISSION_STARTED');
      expect(ambiguousStart.status).toBe('SUBMISSION_STARTED');
      await expect(
        submission.recordOutcome(
          acceptedMessage.identity,
          acceptedOwnerId,
          acceptedReservation.token,
          acceptedReservation.fence,
          {
            kind: 'provider-accepted',
            providerMessageId: 'wamid.synthetic-accepted-p8',
          },
        ),
      ).resolves.toMatchObject({
        status: 'RECORDED',
        submissionState: 'PROVIDER_ACCEPTED',
        reconciliationRequired: false,
      });
      await expect(
        submission.recordOutcome(
          ambiguousMessage.identity,
          ambiguousOwnerId,
          ambiguousReservation.token,
          ambiguousReservation.fence,
          {
            kind: 'outcome-unknown',
            safeFailureCategory: 'synthetic.provider_timeout',
          },
        ),
      ).resolves.toMatchObject({
        status: 'RECORDED',
        submissionState: 'OUTCOME_UNKNOWN',
        reconciliationRequired: true,
      });

      const operations = new WhatsAppOperationsService(
        prisma,
        { get: jest.fn().mockReturnValue(false) } as never,
        new AuditService(prisma),
        new WhatsAppOperationsSignals(),
        policyService,
      );
      await expect(
        operations.updateDispatchControl(
          context(fixture),
          fixture.integrationId,
          {
            enabled: false,
            expectedRevision: 0,
            reasonCode: 'EMERGENCY_ACTION',
          },
        ),
      ).resolves.toMatchObject({ changed: true, enabled: false });

      const acceptedPersisted = await prisma.whatsAppMessage.findUniqueOrThrow({
        where: { id: acceptedMessage.messageId },
      });
      const ambiguousPersisted = await prisma.whatsAppMessage.findUniqueOrThrow(
        {
          where: { id: ambiguousMessage.messageId },
        },
      );
      expect(acceptedPersisted).toMatchObject({
        submissionState: 'PROVIDER_ACCEPTED',
        reservationState: 'NONE',
        providerMessageId: 'wamid.synthetic-accepted-p8',
        reconciliationRequired: false,
      });
      expect(ambiguousPersisted).toMatchObject({
        submissionState: 'OUTCOME_UNKNOWN',
        reservationState: 'UNKNOWN',
        providerMessageId: null,
        reconciliationRequired: true,
      });
      await expect(
        submission.beginSubmission(
          acceptedMessage.identity,
          acceptedOwnerId,
          acceptedReservation.token,
          acceptedReservation.fence,
        ),
      ).resolves.toMatchObject({ status: 'DENIED', reason: 'TERMINAL' });
      await expect(
        submission.beginSubmission(
          ambiguousMessage.identity,
          ambiguousOwnerId,
          ambiguousReservation.token,
          ambiguousReservation.fence,
        ),
      ).resolves.toMatchObject({
        status: 'DENIED',
        reason: 'RECONCILIATION_REQUIRED',
      });
    });

    it('keeps status intake available after disable while denying fresh queued work', async () => {
      const fixture = await createFixture(2);
      await createSpendApprover(fixture);
      const [acceptedMessage, queuedMessage] = fixture.messages;
      if (!acceptedMessage || !queuedMessage)
        throw new Error('missing synthetic messages');
      const submission = new NotificationSubmissionService(prisma);
      const acceptedOwnerId = randomUUID();
      const acceptedReservation = await submission.reserve(
        acceptedMessage.identity,
        'WHATSAPP',
        acceptedOwnerId,
        120_000,
      );
      if (acceptedReservation.status !== 'RESERVED')
        throw new Error('synthetic accepted reservation failed');
      const acceptedStart = await submission.beginSubmission(
        acceptedMessage.identity,
        acceptedOwnerId,
        acceptedReservation.token,
        acceptedReservation.fence,
      );
      expect(acceptedStart.status).toBe('SUBMISSION_STARTED');
      await expect(
        submission.recordOutcome(
          acceptedMessage.identity,
          acceptedOwnerId,
          acceptedReservation.token,
          acceptedReservation.fence,
          {
            kind: 'provider-accepted',
            providerMessageId: 'wamid.synthetic-after-disable',
          },
        ),
      ).resolves.toMatchObject({
        status: 'RECORDED',
        submissionState: 'PROVIDER_ACCEPTED',
      });

      const operations = new WhatsAppOperationsService(
        prisma,
        { get: jest.fn().mockReturnValue(false) } as never,
        new AuditService(prisma),
        new WhatsAppOperationsSignals(),
        policyService,
      );
      await expect(
        operations.updateDispatchControl(
          context(fixture),
          fixture.integrationId,
          {
            enabled: false,
            expectedRevision: 0,
            reasonCode: 'EMERGENCY_ACTION',
          },
        ),
      ).resolves.toMatchObject({ changed: true, enabled: false });

      await expect(
        submission.reserve(
          queuedMessage.identity,
          'WHATSAPP',
          randomUUID(),
          120_000,
        ),
      ).resolves.toMatchObject({
        status: 'DENIED',
        reason: 'WHATSAPP_DISPATCH_DISABLED',
      });

      const integration: WhatsAppWebhookIntegration =
        await prisma.whatsAppTenantIntegration.findFirstOrThrow({
          where: { id: fixture.integrationId, tenantId: fixture.tenantId },
          select: {
            id: true,
            tenantId: true,
            wabaId: true,
            phoneNumberId: true,
            appSecretReference: true,
            verificationTokenReference: true,
          },
        });
      const signals = new WhatsAppOperationsSignals();
      const webhook = new WhatsAppWebhookService(
        prisma,
        { resolveSecret: () => Promise.resolve(null) },
        {
          rateLimit: null,
          rateWindowMs: null,
          maxConcurrentRequests: null,
          concurrencyLeaseMs: null,
          maxPendingPerIntegration: 20,
          maxRetainedInboxRowsPerIntegration: 50,
          workerBatchSize: 20,
        },
        signals,
        policyService,
      );
      const reconciliation = new WhatsAppWebhookReconciliationService(
        prisma,
        new AuditService(prisma),
        policyService,
        signals,
        webhook,
      );
      const payload = {
        object: 'whatsapp_business_account',
        entry: [
          {
            id: integration.wabaId,
            changes: [
              {
                field: 'messages',
                value: {
                  messaging_product: 'whatsapp',
                  metadata: { phone_number_id: integration.phoneNumberId },
                  statuses: [
                    {
                      id: 'wamid.synthetic-after-disable',
                      status: 'delivered',
                      timestamp: '1797897600',
                    },
                  ],
                },
              },
            ],
          },
        ],
      };
      await expect(
        webhook.acceptAuthenticatedPayload(
          integration,
          payload,
          Buffer.from(JSON.stringify(payload)),
        ),
      ).resolves.toMatchObject({ persisted: 1, quarantined: 0 });
      await expect(
        reconciliation.runManualBatch(
          context(fixture),
          fixture.integrationId,
          'PENDING',
        ),
      ).resolves.toMatchObject({ processed: 1, unresolved: 0 });

      const persisted = await prisma.whatsAppMessage.findUniqueOrThrow({
        where: {
          tenantId_id: {
            tenantId: fixture.tenantId,
            id: acceptedMessage.messageId,
          },
        },
      });
      expect(persisted).toMatchObject({
        submissionState: 'PROVIDER_ACCEPTED',
        deliveryStatus: 'DELIVERED',
        providerMessageId: 'wamid.synthetic-after-disable',
      });
      expect(
        await prisma.whatsAppWebhookInbox.count({
          where: {
            tenantId: fixture.tenantId,
            integrationId: fixture.integrationId,
            providerMessageId: 'wamid.synthetic-after-disable',
            processingState: 'PROCESSED',
          },
        }),
      ).toBe(1);
    });

    it('rolls back a dispatch-control transition when its audit append fails', async () => {
      const fixture = await createFixture(0);
      await createSpendApprover(fixture);
      const failingAudit = {
        recordWithClient: jest
          .fn()
          .mockRejectedValue(new Error('synthetic audit failure')),
      } as never;
      const operations = new WhatsAppOperationsService(
        prisma,
        { get: jest.fn().mockReturnValue(false) } as never,
        failingAudit,
        new WhatsAppOperationsSignals(),
        policyService,
      );

      await expect(
        operations.updateDispatchControl(
          context(fixture),
          fixture.integrationId,
          {
            enabled: false,
            expectedRevision: 0,
            reasonCode: 'EMERGENCY_ACTION',
          },
        ),
      ).rejects.toThrow('synthetic audit failure');
      const control = await prisma.whatsAppDispatchControl.findUniqueOrThrow({
        where: {
          tenantId_integrationId: {
            tenantId: fixture.tenantId,
            integrationId: fixture.integrationId,
          },
        },
      });
      expect(control.enabled).toBe(true);
      expect(
        await prisma.whatsAppDispatchControlEvent.count({
          where: { tenantId: fixture.tenantId, controlId: control.id },
        }),
      ).toBe(0);
      expect(
        await prisma.auditLog.count({
          where: {
            tenantId: fixture.tenantId,
            action: 'notification.whatsapp.dispatch_control.updated',
          },
        }),
      ).toBe(0);
    });

    it('serializes same-tenant reservations and never exceeds the approved hard cap', async () => {
      const fixture = await createFixture(12);
      await createSpendApprover(fixture);
      await policyService.approve(context(fixture), {
        policyType: WhatsAppPolicyType.SPEND,
        scopeType: WhatsAppPolicyScopeType.TENANT,
        version: 'spend-concurrency-v1',
        policyDocument: spendDocument('300'),
        sourceReference: 'synthetic:P8-concurrency-record',
        reasonCode: 'SYNTHETIC_TEST_APPROVAL',
        expectedCurrentVersion: null,
      });
      const submission = new NotificationSubmissionService(prisma);
      const started: Array<{
        messageId: string;
        identity: NotificationIntentIdentity;
        ownerId: string;
        token: string;
        fence: number;
      }> = [];
      for (const message of fixture.messages) {
        const ownerId = randomUUID();
        const reserved = await submission.reserve(
          message.identity,
          'WHATSAPP',
          ownerId,
          120_000,
        );
        if (reserved.status !== 'RESERVED')
          throw new Error(`synthetic reserve failed: ${reserved.reason}`);
        const authorized = await submission.beginSubmission(
          message.identity,
          ownerId,
          reserved.token,
          reserved.fence,
        );
        if (authorized.status !== 'SUBMISSION_STARTED') {
          throw new Error(
            `synthetic submission boundary failed: ${authorized.reason}`,
          );
        }
        started.push({
          messageId: message.messageId,
          identity: message.identity,
          ownerId,
          token: reserved.token,
          fence: reserved.fence,
        });
      }

      const results = await Promise.all(
        started.map((item) =>
          spendGuard.authorize({
            tenantId: fixture.tenantId,
            messageId: item.messageId,
          }),
        ),
      );
      expect(results.filter((result) => result.allowed)).toHaveLength(3);
      expect(
        results.filter(
          (result) =>
            !result.allowed &&
            result.reasonCode === 'whatsapp.spend_limit_reached',
        ),
      ).toHaveLength(9);
      const reservations = await prisma.whatsAppSpendReservation.findMany({
        where: { tenantId: fixture.tenantId },
        orderBy: { createdAt: 'asc' },
      });
      expect(reservations).toHaveLength(3);
      expect(
        reservations.reduce((sum, row) => sum + row.estimatedMinorUnits, 0n),
      ).toBe(300n);

      const acceptedIndex = results.findIndex((result) => result.allowed);
      const accepted = started[acceptedIndex];
      expect(accepted).toBeDefined();
      if (!accepted) return;
      const outcome = {
        kind: 'provider-accepted' as const,
        providerMessageId: 'wamid.synthetic-p8',
      };
      await expect(
        submission.recordOutcome(
          accepted.identity,
          accepted.ownerId,
          accepted.token,
          accepted.fence,
          outcome,
          async (tx) => {
            await spendGuard.recordOutcomeInTransaction(tx, {
              tenantId: fixture.tenantId,
              messageId: accepted.messageId,
              outcome,
            });
            throw new Error('synthetic P8 rollback verification');
          },
        ),
      ).rejects.toThrow('synthetic P8 rollback verification');
      const rolledBackReservation =
        await prisma.whatsAppSpendReservation.findUniqueOrThrow({
          where: {
            tenantId_messageId: {
              tenantId: fixture.tenantId,
              messageId: accepted.messageId,
            },
          },
        });
      expect(rolledBackReservation.status).toBe('RESERVED');
      expect(
        await prisma.whatsAppSpendLedgerEvent.count({
          where: { reservationId: rolledBackReservation.id },
        }),
      ).toBe(1);
      expect(
        (
          await prisma.whatsAppMessage.findUniqueOrThrow({
            where: { id: accepted.messageId },
          })
        ).submissionState,
      ).toBe('IN_FLIGHT');

      const recorded = await submission.recordOutcome(
        accepted.identity,
        accepted.ownerId,
        accepted.token,
        accepted.fence,
        outcome,
        (tx) =>
          spendGuard.recordOutcomeInTransaction(tx, {
            tenantId: fixture.tenantId,
            messageId: accepted.messageId,
            outcome,
          }),
      );
      expect(recorded.status).toBe('RECORDED');
      const reservation =
        await prisma.whatsAppSpendReservation.findUniqueOrThrow({
          where: {
            tenantId_messageId: {
              tenantId: fixture.tenantId,
              messageId: accepted.messageId,
            },
          },
        });
      expect(reservation.status).toBe('AWAITING_ACTUAL');
      expect(reservation.revision).toBe(2);

      const reconciled = await spendGuard.reconcileActual(
        context(fixture),
        reservation.id,
        {
          expectedRevision: reservation.revision,
          actualChargeMinorUnits: '75',
          currency: 'NGN',
          sourceEventReference: 'synthetic:invoice-line-1',
          sourceVersion: 'synthetic-invoice-v1',
          reasonCode: 'SYNTHETIC_RECONCILIATION',
        },
      );
      expect(reconciled).toMatchObject({
        status: 'ACTUAL_RECONCILED',
        changed: true,
        hardLimitExceeded: false,
      });
      const ledger = await spendGuard.reservationHistory(
        context(fixture),
        reservation.id,
      );
      expect(ledger.reservation.actualChargeMinorUnits).toBe('75');
      expect(ledger.events.map((event) => event.eventType)).toEqual([
        'RESERVED',
        'AWAITING_ACTUAL',
        'ACTUAL_CHARGE_RECONCILED',
      ]);
      expect(ledger.events[2]?.auditCorrelation).toMatchObject({
        status: 'CORRELATED',
      });
      const reconciledEventId =
        await prisma.whatsAppSpendLedgerEvent.findFirstOrThrow({
          where: {
            reservationId: reservation.id,
            eventType: 'ACTUAL_CHARGE_RECONCILED',
          },
          select: { id: true },
        });
      await expect(
        prisma.whatsAppSpendLedgerEvent.delete({
          where: { id: reconciledEventId.id },
        }),
      ).rejects.toThrow();

      const releasedIndex = results.findIndex(
        (result, index) => result.allowed && index !== acceptedIndex,
      );
      const releasedMessage = started[releasedIndex];
      expect(releasedMessage).toBeDefined();
      if (!releasedMessage) return;
      const nonSubmission = {
        kind: 'confirmed-non-submission' as const,
        proof: 'LOCAL_PRE_SEND' as const,
        proofReference: randomUUID(),
        safeFailureCategory: 'synthetic-pre-send',
      };
      await submission.recordOutcome(
        releasedMessage.identity,
        releasedMessage.ownerId,
        releasedMessage.token,
        releasedMessage.fence,
        nonSubmission,
        (tx) =>
          spendGuard.recordOutcomeInTransaction(tx, {
            tenantId: fixture.tenantId,
            messageId: releasedMessage.messageId,
            outcome: nonSubmission,
          }),
      );
      const releasedReservation =
        await prisma.whatsAppSpendReservation.findUniqueOrThrow({
          where: {
            tenantId_messageId: {
              tenantId: fixture.tenantId,
              messageId: releasedMessage.messageId,
            },
          },
        });
      expect(releasedReservation.status).toBe('RELEASED_NON_SUBMISSION');
      expect(
        await prisma.whatsAppSpendLedgerEvent.findFirst({
          where: {
            reservationId: releasedReservation.id,
            eventType: 'CONFIRMED_NON_SUBMISSION_RELEASED',
          },
        }),
      ).not.toBeNull();

      const unknownIndex = results.findIndex(
        (result, index) =>
          result.allowed && index !== acceptedIndex && index !== releasedIndex,
      );
      const unknownMessage = started[unknownIndex];
      expect(unknownMessage).toBeDefined();
      if (!unknownMessage) return;
      const unknownOutcome = {
        kind: 'outcome-unknown' as const,
        safeFailureCategory: 'synthetic-timeout-after-boundary',
      };
      await submission.recordOutcome(
        unknownMessage.identity,
        unknownMessage.ownerId,
        unknownMessage.token,
        unknownMessage.fence,
        unknownOutcome,
        (tx) =>
          spendGuard.recordOutcomeInTransaction(tx, {
            tenantId: fixture.tenantId,
            messageId: unknownMessage.messageId,
            outcome: unknownOutcome,
          }),
      );
      const unknownReservation =
        await prisma.whatsAppSpendReservation.findUniqueOrThrow({
          where: {
            tenantId_messageId: {
              tenantId: fixture.tenantId,
              messageId: unknownMessage.messageId,
            },
          },
        });
      expect(unknownReservation.status).toBe('OUTCOME_UNKNOWN');
    });

    it('records an over-cap actual charge and fails future authorization closed', async () => {
      const fixture = await createFixture(2);
      await createSpendApprover(fixture);
      await policyService.approve(context(fixture), {
        policyType: WhatsAppPolicyType.SPEND,
        scopeType: WhatsAppPolicyScopeType.TENANT,
        version: 'spend-over-cap-v1',
        policyDocument: spendDocument('100'),
        sourceReference: 'synthetic:P8-over-cap-record',
        reasonCode: 'SYNTHETIC_TEST_APPROVAL',
        expectedCurrentVersion: null,
      });
      const submission = new NotificationSubmissionService(prisma);
      const message = fixture.messages[0];
      if (!message) throw new Error('missing synthetic message');
      const ownerId = randomUUID();
      const reserved = await submission.reserve(
        message.identity,
        'WHATSAPP',
        ownerId,
        120_000,
      );
      if (reserved.status !== 'RESERVED')
        throw new Error('synthetic reserve failed');
      const started = await submission.beginSubmission(
        message.identity,
        ownerId,
        reserved.token,
        reserved.fence,
      );
      if (started.status !== 'SUBMISSION_STARTED')
        throw new Error('synthetic submission boundary failed');
      const allowed = await spendGuard.authorize({
        tenantId: fixture.tenantId,
        messageId: message.messageId,
      });
      expect(allowed.allowed).toBe(true);
      const outcome = {
        kind: 'provider-accepted' as const,
        providerMessageId: 'wamid.synthetic-over-cap',
      };
      await submission.recordOutcome(
        message.identity,
        ownerId,
        reserved.token,
        reserved.fence,
        outcome,
        (tx) =>
          spendGuard.recordOutcomeInTransaction(tx, {
            tenantId: fixture.tenantId,
            messageId: message.messageId,
            outcome,
          }),
      );
      const reservation =
        await prisma.whatsAppSpendReservation.findUniqueOrThrow({
          where: {
            tenantId_messageId: {
              tenantId: fixture.tenantId,
              messageId: message.messageId,
            },
          },
        });
      const actual = await spendGuard.reconcileActual(
        context(fixture),
        reservation.id,
        {
          expectedRevision: reservation.revision,
          actualChargeMinorUnits: '150',
          currency: 'NGN',
          sourceEventReference: 'synthetic:invoice-line-over-cap',
          sourceVersion: 'synthetic-invoice-v1',
          reasonCode: 'SYNTHETIC_RECONCILIATION',
        },
      );
      expect(actual.hardLimitExceeded).toBe(true);
      const nextMessage = fixture.messages[1];
      if (!nextMessage) throw new Error('missing second synthetic message');
      const nextOwner = randomUUID();
      const nextReservation = await submission.reserve(
        nextMessage.identity,
        'WHATSAPP',
        nextOwner,
        120_000,
      );
      if (nextReservation.status !== 'RESERVED')
        throw new Error('second synthetic reserve failed');
      const nextStarted = await submission.beginSubmission(
        nextMessage.identity,
        nextOwner,
        nextReservation.token,
        nextReservation.fence,
      );
      if (nextStarted.status !== 'SUBMISSION_STARTED')
        throw new Error('second synthetic submission boundary failed');
      await expect(
        spendGuard.authorize({
          tenantId: fixture.tenantId,
          messageId: nextMessage.messageId,
        }),
      ).resolves.toMatchObject({
        allowed: false,
        reasonCode: 'whatsapp.spend_limit_reached',
      });
    });

    it('manually reconciles synthetic webhook intake through late acceptance and projection', async () => {
      const fixture = await createFixture(1);
      const message = fixture.messages[0];
      if (!message) throw new Error('missing synthetic message');
      const integration: WhatsAppWebhookIntegration =
        await prisma.whatsAppTenantIntegration.findFirstOrThrow({
          where: { id: fixture.integrationId, tenantId: fixture.tenantId },
          select: {
            id: true,
            tenantId: true,
            wabaId: true,
            phoneNumberId: true,
            appSecretReference: true,
            verificationTokenReference: true,
          },
        });
      const signals = new WhatsAppOperationsSignals();
      const audit = new AuditService(prisma);
      const webhook = new WhatsAppWebhookService(
        prisma,
        { resolveSecret: () => Promise.resolve(null) },
        {
          rateLimit: null,
          rateWindowMs: null,
          maxConcurrentRequests: null,
          concurrencyLeaseMs: null,
          maxPendingPerIntegration: 20,
          maxRetainedInboxRowsPerIntegration: 50,
          workerBatchSize: 20,
        },
        signals,
        policyService,
      );
      const reconciliation = new WhatsAppWebhookReconciliationService(
        prisma,
        audit,
        policyService,
        signals,
        webhook,
      );
      await expect(
        reconciliation.runManualBatch(
          context(fixture),
          fixture.integrationId,
          'PENDING',
        ),
      ).rejects.toMatchObject({ status: 403 });
      expect(signals.snapshot().counters['webhook.worker_invoked'] ?? 0).toBe(
        0,
      );
      await createSpendApprover(fixture);
      const providerMessageId = 'wamid.synthetic-manual-late-acceptance=';
      const payload = {
        object: 'whatsapp_business_account',
        entry: [
          {
            id: integration.wabaId,
            changes: [
              {
                field: 'messages',
                value: {
                  messaging_product: 'whatsapp',
                  metadata: { phone_number_id: integration.phoneNumberId },
                  statuses: [
                    {
                      id: providerMessageId,
                      status: 'delivered',
                      timestamp: '1797897600',
                      recipient_id: '15555550123',
                    },
                  ],
                },
              },
            ],
          },
        ],
      };
      await expect(
        webhook.acceptAuthenticatedPayload(
          integration,
          payload,
          Buffer.from(JSON.stringify(payload)),
        ),
      ).resolves.toMatchObject({ persisted: 1, quarantined: 0 });

      await expect(
        reconciliation.runManualBatch(
          context(fixture),
          fixture.integrationId,
          'PENDING',
        ),
      ).resolves.toMatchObject({
        phase: 'PENDING',
        processed: 0,
        unresolved: 1,
        conflicts: 0,
      });
      await prisma.whatsAppMessage.update({
        where: {
          tenantId_id: { tenantId: fixture.tenantId, id: message.messageId },
        },
        data: {
          providerMessageId,
          submissionState: 'PROVIDER_ACCEPTED',
          deliveryStatus: 'ACCEPTED',
          acceptedAt: new Date(),
        },
      });
      await prisma.notificationRoutingDecision.update({
        where: {
          tenantId_id: { tenantId: fixture.tenantId, id: message.routeId },
        },
        data: { submissionState: 'PROVIDER_ACCEPTED' },
      });

      await expect(
        reconciliation.runManualBatch(
          context(fixture),
          fixture.integrationId,
          'UNMATCHED',
        ),
      ).resolves.toMatchObject({
        phase: 'UNMATCHED',
        processed: 1,
        unresolved: 0,
        conflicts: 0,
      });
      await expect(
        reconciliation.runManualBatch(
          context(fixture),
          fixture.integrationId,
          'UNMATCHED',
        ),
      ).resolves.toMatchObject({ processed: 0, unresolved: 0, conflicts: 0 });
      const foreignFixture = await createFixture(0);
      await expect(
        reconciliation.runManualBatch(
          context(fixture),
          foreignFixture.integrationId,
          'PENDING',
        ),
      ).rejects.toMatchObject({ status: 404 });

      const projected = await prisma.whatsAppMessage.findUniqueOrThrow({
        where: {
          tenantId_id: { tenantId: fixture.tenantId, id: message.messageId },
        },
      });
      expect(projected.deliveryStatus).toBe('DELIVERED');
      const inbox = await prisma.whatsAppWebhookInbox.findFirstOrThrow({
        where: {
          tenantId: fixture.tenantId,
          integrationId: fixture.integrationId,
          providerMessageId,
        },
      });
      expect(inbox.processingState).toBe('PROCESSED');
      const auditEvents = await prisma.auditLog.findMany({
        where: {
          tenantId: fixture.tenantId,
          actorId: fixture.adminId,
          entityId: fixture.integrationId,
          action: {
            startsWith: 'notification.whatsapp.webhook_reconciliation.',
          },
        },
        select: { action: true, requestId: true, metadata: true },
      });
      expect(
        auditEvents.filter((event) => event.action.endsWith('.started')),
      ).toHaveLength(3);
      expect(
        auditEvents.filter((event) => event.action.endsWith('.completed')),
      ).toHaveLength(3);
      expect(
        auditEvents.filter((event) => event.action.endsWith('.denied')),
      ).toHaveLength(1);
      const deniedEvent = auditEvents.find((event) =>
        event.action.endsWith('.denied'),
      );
      expect(deniedEvent?.requestId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );
      expect(deniedEvent?.metadata).toMatchObject({
        phase: 'PENDING',
        failureCategory: 'OPERATOR_NOT_AUTHORIZED',
      });
      expect(new Set(auditEvents.map((event) => event.requestId)).size).toBe(4);
      expect(signals.snapshot().counters['webhook.worker_invoked']).toBe(3);
      expect(signals.snapshot().counters['webhook.worker_processed']).toBe(1);
      expect(signals.snapshot().counters['webhook.worker_unresolved']).toBe(1);
    });

    it('protects concurrent manual invocations with database row locks', async () => {
      const fixture = await createFixture(1);
      await createSpendApprover(fixture);
      const message = fixture.messages[0];
      if (!message) throw new Error('missing synthetic message');
      const integration: WhatsAppWebhookIntegration =
        await prisma.whatsAppTenantIntegration.findFirstOrThrow({
          where: { id: fixture.integrationId, tenantId: fixture.tenantId },
          select: {
            id: true,
            tenantId: true,
            wabaId: true,
            phoneNumberId: true,
            appSecretReference: true,
            verificationTokenReference: true,
          },
        });
      const signals = new WhatsAppOperationsSignals();
      const audit = new AuditService(prisma);
      const webhook = new WhatsAppWebhookService(
        prisma,
        { resolveSecret: () => Promise.resolve(null) },
        {
          rateLimit: null,
          rateWindowMs: null,
          maxConcurrentRequests: null,
          concurrencyLeaseMs: null,
          maxPendingPerIntegration: 20,
          maxRetainedInboxRowsPerIntegration: 50,
          workerBatchSize: 20,
        },
        signals,
        policyService,
      );
      const reconciliation = new WhatsAppWebhookReconciliationService(
        prisma,
        audit,
        policyService,
        signals,
        webhook,
      );
      const providerMessageId = 'wamid.synthetic-manual-concurrent=';
      await prisma.whatsAppMessage.update({
        where: {
          tenantId_id: { tenantId: fixture.tenantId, id: message.messageId },
        },
        data: {
          providerMessageId,
          submissionState: 'PROVIDER_ACCEPTED',
          deliveryStatus: 'ACCEPTED',
          acceptedAt: new Date(),
        },
      });
      const payload = {
        object: 'whatsapp_business_account',
        entry: [
          {
            id: integration.wabaId,
            changes: [
              {
                field: 'messages',
                value: {
                  messaging_product: 'whatsapp',
                  metadata: { phone_number_id: integration.phoneNumberId },
                  statuses: [
                    {
                      id: providerMessageId,
                      status: 'delivered',
                      timestamp: '1797897600',
                    },
                  ],
                },
              },
            ],
          },
        ],
      };
      await webhook.acceptAuthenticatedPayload(
        integration,
        payload,
        Buffer.from(JSON.stringify(payload)),
      );

      const results = await Promise.all([
        reconciliation.runManualBatch(
          context(fixture),
          fixture.integrationId,
          'PENDING',
        ),
        reconciliation.runManualBatch(
          context(fixture),
          fixture.integrationId,
          'PENDING',
        ),
      ]);

      expect(
        results.reduce((total, result) => total + result.processed, 0),
      ).toBe(1);
      expect(
        results.reduce((total, result) => total + result.unresolved, 0),
      ).toBe(0);
      const projected = await prisma.whatsAppMessage.findUniqueOrThrow({
        where: {
          tenantId_id: { tenantId: fixture.tenantId, id: message.messageId },
        },
      });
      expect(projected.deliveryStatus).toBe('DELIVERED');
      expect(
        await prisma.whatsAppWebhookInbox.count({
          where: {
            tenantId: fixture.tenantId,
            integrationId: fixture.integrationId,
            providerMessageId,
            processingState: 'PROCESSED',
          },
        }),
      ).toBe(1);
      expect(signals.snapshot().counters['webhook.worker_invoked']).toBe(2);
    });
  },
);

function context(fixture: Pick<Fixture, 'tenantId' | 'adminId'>): AuthContext {
  return {
    session: {} as AuthContext['session'],
    user: {
      id: fixture.adminId,
      tenantId: fixture.tenantId,
      role: UserRole.ADMIN,
    } as AuthContext['user'],
  };
}

function spendDocument(hardLimitMinorUnits: string): Record<string, unknown> {
  const now = new Date();
  return {
    currency: 'NGN',
    priceSourceVersion: 'synthetic-price-v1',
    periodStart: new Date(now.getTime() - 60 * 60_000).toISOString(),
    periodEnd: new Date(now.getTime() + 60 * 60_000).toISOString(),
    unitPriceMinorUnits: '100',
    softLimitMinorUnits: hardLimitMinorUnits === '100' ? null : '200',
    hardLimitMinorUnits,
  };
}

async function createSpendApprover(fixture: Fixture): Promise<void> {
  for (const policyType of [
    WhatsAppPolicyType.SPEND,
    WhatsAppPolicyType.OPERATIONS_ACCESS,
    WhatsAppPolicyType.CAPACITY,
  ]) {
    await prisma.whatsAppPolicyApproverGrant.create({
      data: {
        id: randomUUID(),
        approverTenantId: fixture.tenantId,
        approverUserId: fixture.adminId,
        policyType,
        scopeType: WhatsAppPolicyScopeType.TENANT,
        scopeKey: `TENANT:${fixture.tenantId}`,
        scopeTenantId: fixture.tenantId,
        validFrom: new Date(Date.now() - 60_000),
        sourceReference: 'synthetic:P8-grant-record',
        provisionedByReference: 'synthetic:test-provisioner',
      },
    });
  }
  await policyService.approve(context(fixture), {
    policyType: WhatsAppPolicyType.OPERATIONS_ACCESS,
    scopeType: WhatsAppPolicyScopeType.TENANT,
    version: 'operators-v1',
    policyDocument: { operatorUserIds: [fixture.adminId] },
    sourceReference: 'synthetic:P8-operator-record',
    reasonCode: 'SYNTHETIC_TEST_APPROVAL',
    expectedCurrentVersion: null,
  });
}

async function createTenantOnly(): Promise<
  Pick<Fixture, 'tenantId' | 'adminId'>
> {
  const tenantId = randomUUID();
  const adminId = randomUUID();
  await prisma.tenant.create({
    data: { id: tenantId, name: `p8-${tenantId.slice(0, 8)}` },
  });
  await prisma.user.create({
    data: {
      id: adminId,
      tenantId,
      username: `p8-${adminId.slice(0, 8)}`,
      role: UserRole.ADMIN,
    },
  });
  return { tenantId, adminId };
}

async function createFixture(messageCount: number): Promise<Fixture> {
  const tenantId = randomUUID();
  const adminId = randomUUID();
  const branchId = randomUUID();
  const customerId = randomUUID();
  const integrationId = randomUUID();
  const templateBindingId = randomUUID();
  const preferenceId = randomUUID();
  const preferenceEventId = randomUUID();
  const consentStateId = randomUUID();
  const consentEventId = randomUUID();
  const phoneNumberId = `${Date.now()}${String(Math.floor(Math.random() * 1_000_000)).padStart(6, '0')}`;
  const phoneE164 = `+234${String(Date.now()).slice(-10)}${String(Math.floor(Math.random() * 10))}`;
  const notificationType = 'earn-confirmed';
  const templateContract = getWhatsAppTemplateContract(notificationType);

  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "Tenant" ("id", "name", "createdAt", "updatedAt")
    VALUES (${tenantId}, ${`p8-${tenantId.slice(0, 8)}`}, now(), now())
  `);
  await prisma.user.create({
    data: {
      id: adminId,
      tenantId,
      username: `p8-${adminId.slice(0, 8)}`,
      role: UserRole.ADMIN,
    },
  });
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "Branch" ("id", "tenantId", "name", "createdAt", "updatedAt")
    VALUES (${branchId}, ${tenantId}, 'P8 synthetic branch', now(), now())
  `);
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "Customer" (
      "id", "tenantId", "branchId", "fullName", "phoneE164", "createdAt", "updatedAt"
    ) VALUES (
      ${customerId}, ${tenantId}, ${branchId}, 'P8 synthetic customer', ${phoneE164}, now(), now()
    )
  `);
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "WhatsAppTenantIntegration" (
      "id", "tenantId", "wabaId", "phoneNumberId", "enabled", "accessTokenSecretReference", "appSecretReference", "createdAt"
    ) VALUES (
      ${integrationId}, ${tenantId}, ${phoneNumberId}, ${phoneNumberId}, TRUE,
      'test://synthetic-token', 'test://synthetic-app-secret-reference', now()
    )
  `);
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "WhatsAppDispatchControl" (
      "id", "tenantId", "integrationId", "enabled", "changedAt"
    ) VALUES (${randomUUID()}, ${tenantId}, ${integrationId}, TRUE, now())
  `);
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "WhatsAppTemplateBinding" (
      "id", "tenantId", "integrationId", "notificationType", "templateId", "templateName", "language", "category", "version", "status", "enabled", "approvedAt", "statusVerifiedAt", "parameterFormat", "expectedParameters", "approvedContentHash"
    ) VALUES (
      ${templateBindingId}, ${tenantId}, ${integrationId}, ${notificationType}::"NotificationType", 'synthetic-template-id',
      ${templateContract.proposedName}, 'en_US', 'UTILITY', 1, 'APPROVED'::"WhatsAppTemplateStatus", TRUE,
      now(), now(), 'POSITIONAL', ${JSON.stringify(templateContract.expectedParameters)}::jsonb,
      ${getWhatsAppTemplateContentHash(notificationType)}
    )
  `);
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "CustomerNotificationPreference" (
      "id", "tenantId", "customerId", "channel", "source", "changedAt", "version"
    ) VALUES (${preferenceId}, ${tenantId}, ${customerId}, 'WHATSAPP'::"NotificationChannel", 'p8-synthetic-test', now(), 1)
  `);
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "CustomerNotificationPreferenceEvent" (
      "id", "tenantId", "customerId", "preferenceId", "channel", "source", "changedAt", "version"
    ) VALUES (${preferenceEventId}, ${tenantId}, ${customerId}, ${preferenceId}, 'WHATSAPP'::"NotificationChannel", 'p8-synthetic-test', now(), 1)
  `);
  await prisma.$executeRaw(Prisma.sql`
    UPDATE "CustomerNotificationPreference" SET "currentEventId" = ${preferenceEventId}
    WHERE "tenantId" = ${tenantId} AND "customerId" = ${customerId}
  `);
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "WhatsAppConsentEvent" (
      "id", "tenantId", "customerId", "action", "authorized", "notificationTypes", "noticeVersion", "validFrom", "validUntil", "captureMethod", "directCustomerEvidence", "capturedAt"
    ) VALUES (
      ${consentEventId}, ${tenantId}, ${customerId}, 'GRANT'::"ConsentEventAction", TRUE, ${notificationTypesSql}, 1,
      now() - interval '1 minute', NULL, 'CUSTOMER_DIRECT'::"EvidenceCaptureMethod", TRUE, now()
    )
  `);
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "WhatsAppConsentState" (
      "id", "tenantId", "customerId", "status", "authorized", "notificationTypes", "noticeVersion", "validFrom", "validUntil", "captureMethod", "directCustomerEvidence", "capturedAt", "currentEventId"
    ) VALUES (
      ${consentStateId}, ${tenantId}, ${customerId}, 'ACTIVE'::"ConsentStateStatus", TRUE, ${notificationTypesSql}, 1,
      now() - interval '1 minute', NULL, 'CUSTOMER_DIRECT'::"EvidenceCaptureMethod", TRUE, now(), ${consentEventId}
    )
  `);

  const messages: Array<{
    messageId: string;
    routeId: string;
    identity: NotificationIntentIdentity;
  }> = [];
  for (let index = 0; index < messageCount; index += 1) {
    const routeId = randomUUID();
    const occurrenceId = randomUUID();
    const messageId = randomUUID();
    const outboxEventId = randomUUID();
    const identity: NotificationIntentIdentity = {
      tenantId,
      customerId,
      notificationType,
      occurrenceId,
    };
    await prisma.$executeRaw(Prisma.sql`
      INSERT INTO "NotificationRoutingDecision" (
        "id", "tenantId", "customerId", "notificationType", "occurrenceId", "channel", "decision", "action", "reason", "preferenceEvidenceId", "consentEvidenceId"
      ) VALUES (
        ${routeId}, ${tenantId}, ${customerId}, ${notificationType}::"NotificationType", ${occurrenceId},
        'WHATSAPP'::"NotificationChannel", 'ROUTE_SELECTED', 'route', 'ROUTE_SELECTED', ${preferenceEventId}, ${consentEventId}
      )
    `);
    await prisma.$executeRaw(Prisma.sql`
      INSERT INTO "NotificationRouteRevision" (
        "id", "tenantId", "customerId", "notificationType", "decisionId", "revision", "channel", "decision", "action", "reason", "preferenceEvidenceId", "consentEvidenceId", "fallbackEvidenceId"
      ) VALUES (
        ${randomUUID()}, ${tenantId}, ${customerId}, ${notificationType}::"NotificationType", ${routeId}, 1,
        'WHATSAPP'::"NotificationChannel", 'ROUTE_SELECTED', 'route', 'ROUTE_SELECTED', ${preferenceEventId}, ${consentEventId}, NULL
      )
    `);
    await prisma.outboxEvent.create({
      data: {
        id: outboxEventId,
        tenantId,
        aggregateType: 'notification',
        aggregateId: routeId,
        eventType: 'whatsapp.send',
        payload: {
          variables: { receiptId: `p8-${index}`, creditKobo: '10000' },
        },
        status: 'QUEUED',
      },
    });
    await prisma.whatsAppMessage.create({
      data: {
        id: messageId,
        tenantId,
        customerId,
        routingDecisionId: routeId,
        integrationId,
        outboxEventId,
        templateBindingId,
        templateNameSnapshot: templateContract.proposedName,
        templateLanguageSnapshot: 'en_US',
      },
    });
    messages.push({ messageId, routeId, identity });
  }
  return {
    tenantId,
    adminId,
    customerId,
    integrationId,
    templateBindingId,
    messages,
  };
}
