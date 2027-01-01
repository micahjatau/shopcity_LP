import { randomUUID } from 'node:crypto';
import {
  UserRole,
  WhatsAppPolicyScopeType,
  WhatsAppPolicyType,
} from '@prisma/client';
import type { AuthContext } from '../src/common/auth/session.types';
import { PrismaService } from '../src/database/prisma.service';
import { AuditService } from '../src/modules/audit/audit.service';
import { WhatsAppEvidenceLifecycleService } from '../src/modules/notifications/whatsapp-evidence-lifecycle.service';
import { WhatsAppPolicyService } from '../src/modules/notifications/whatsapp-policy.service';

const rawDatabaseUrl = process.env.SHOPCITY_P8C_DATABASE_URL;
if (rawDatabaseUrl !== undefined && rawDatabaseUrl.trim() === '') {
  throw new Error('P8-C integration database URL must not be empty');
}
if (process.env.GITHUB_ACTIONS === 'true' && rawDatabaseUrl === undefined) {
  throw new Error('P8-C integration database is required in hosted CI');
}
const enabled = rawDatabaseUrl !== undefined;
if (rawDatabaseUrl) {
  const target = new URL(rawDatabaseUrl);
  const localTaskFixture =
    target.hostname === '172.31.253.2' && target.port === '5432';
  const hostedCiFixture =
    process.env.GITHUB_ACTIONS === 'true' &&
    process.env.CI === 'true' &&
    process.env.SHOPCITY_P8C_CI_FIXTURE === 'github-actions-postgres-v1' &&
    target.hostname === '127.0.0.1' &&
    target.port === '5432';
  if (
    process.env.SHOPCITY_P8C_DISPOSABLE !== 'YES' ||
    (!localTaskFixture && !hostedCiFixture) ||
    target.username !== 'p8c_test' ||
    target.pathname !== '/shopcity_p8c_test'
  ) {
    throw new Error(
      'Refusing P8-C integration test outside its task-owned database',
    );
  }
}

const describeDisposable = enabled ? describe : describe.skip;

type Fixture = {
  tenantId: string;
  adminId: string;
  integrationId: string;
  context: AuthContext;
};

let prisma: PrismaService;
let policyService: WhatsAppPolicyService;
let lifecycle: WhatsAppEvidenceLifecycleService;
let previousDatabaseUrl: string | undefined;

describeDisposable(
  'P8-C evidence lifecycle (task-owned synthetic PostgreSQL only)',
  () => {
    beforeAll(async () => {
      previousDatabaseUrl = process.env.DATABASE_URL;
      process.env.DATABASE_URL = rawDatabaseUrl;
      prisma = new PrismaService();
      await prisma.$connect();
      const identity = await prisma.$queryRaw<
        Array<{ databaseName: string; migrationApplied: boolean }>
      >`
      SELECT current_database() AS "databaseName",
        EXISTS (
          SELECT 1 FROM "_prisma_migrations"
          WHERE "migration_name" = '20270101103000_p8c_evidence_lifecycle'
            AND "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL
        ) AS "migrationApplied"
    `;
      if (
        identity[0]?.databaseName !== 'shopcity_p8c_test' ||
        !identity[0]?.migrationApplied
      ) {
        throw new Error(
          'P8-C disposable database identity or migration check failed',
        );
      }
      const audit = new AuditService(prisma);
      policyService = new WhatsAppPolicyService(prisma, audit);
      lifecycle = new WhatsAppEvidenceLifecycleService(
        prisma,
        policyService,
        audit,
      );
    });

    afterAll(async () => {
      await prisma?.$disconnect();
      if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = previousDatabaseUrl;
    });

    it('exports bounded allowlisted evidence and never exposes another tenant or raw identifiers', async () => {
      const owner = await createFixture({ export: true, retention: false });
      const other = await createFixture({ export: true, retention: false });
      const ownerInbox = await createInbox(owner, {
        normalizedStatus: 'DELIVERED',
        processingState: 'PROCESSED',
        receivedAt: new Date(Date.now() - 10_000),
      });
      await createInbox(other, {
        normalizedStatus: 'READ',
        processingState: 'PROCESSED',
        receivedAt: new Date(Date.now() - 10_000),
      });

      const result = await lifecycle.exportEvidence(owner.context);

      expect(result.recordCount).toBe(1);
      expect(result.records[0]).toMatchObject({
        normalizedStatus: 'DELIVERED',
        authenticated: true,
        processingState: 'PROCESSED',
      });
      const output = JSON.stringify(result);
      expect(output).not.toContain(owner.tenantId);
      expect(output).not.toContain(other.tenantId);
      expect(output).not.toContain(owner.integrationId);
      expect(output).not.toContain(ownerInbox.id);
      expect(output).not.toMatch(
        /providerMessageId|messageId|deduplicationKey|rawBody/i,
      );

      const audit = await prisma.auditLog.findFirst({
        where: {
          tenantId: owner.tenantId,
          action: 'notification.whatsapp.evidence.exported',
        },
        orderBy: { createdAt: 'desc' },
        select: { actorId: true, metadata: true },
      });
      expect(audit?.actorId).toBe(owner.adminId);
      expect(JSON.stringify(audit?.metadata)).not.toContain(ownerInbox.id);
    });

    it('rejects export without a distinct effective export policy before querying evidence', async () => {
      const fixture = await createFixture({ export: false, retention: false });
      await createInbox(fixture, {
        normalizedStatus: 'DELIVERED',
        processingState: 'PROCESSED',
      });

      await expect(
        lifecycle.exportEvidence(fixture.context),
      ).rejects.toMatchObject({
        status: 403,
      });
      expect(
        await prisma.whatsAppWebhookInbox.count({
          where: { tenantId: fixture.tenantId },
        }),
      ).toBe(1);
    });

    it('blocks counts when retention approval is absent and leaves evidence unchanged', async () => {
      const fixture = await createFixture({ export: false, retention: false });
      await createInbox(fixture, {
        normalizedStatus: 'DELIVERED',
        processingState: 'PROCESSED',
        receivedAt: new Date(Date.now() - 10_000),
      });
      const before = await prisma.whatsAppWebhookInbox.count({
        where: { tenantId: fixture.tenantId },
      });

      const result = await lifecycle.runRetentionDryRun(fixture.context);

      expect(result).toMatchObject({
        status: 'BLOCKED_NO_EFFECTIVE_POLICY',
        ageEligibleCount: null,
        heldCount: null,
        eligibleCount: null,
        deletionExecuted: false,
      });
      expect(
        await prisma.whatsAppWebhookInbox.count({
          where: { tenantId: fixture.tenantId },
        }),
      ).toBe(before);
    });

    it('uses only synthetic approved retention and excludes active legal holds without deleting', async () => {
      const fixture = await createFixture({ export: false, retention: true });
      const old = new Date(Date.now() - 60_000);
      const held = await createInbox(fixture, {
        normalizedStatus: 'DELIVERED',
        processingState: 'PROCESSED',
        receivedAt: old,
      });
      await createInbox(fixture, {
        normalizedStatus: 'READ',
        processingState: 'QUARANTINED',
        receivedAt: old,
      });
      await lifecycle.placeLegalHold(fixture.context, {
        webhookInboxId: held.id,
        sourceReference: 'synthetic:p8c-hold-01',
      });
      const before = await prisma.whatsAppWebhookInbox.count({
        where: { tenantId: fixture.tenantId },
      });

      const result = await lifecycle.runRetentionDryRun(fixture.context);

      expect(result).toMatchObject({
        status: 'READY',
        retentionPolicyVersion: expect.stringMatching(
          /^synthetic-retention-/,
        ) as never,
        minimumAgeMs: 1_000,
        ageEligibleCount: 2,
        heldCount: 1,
        eligibleCount: 1,
        deletionExecuted: false,
      });
      expect(
        await prisma.whatsAppWebhookInbox.count({
          where: { tenantId: fixture.tenantId },
        }),
      ).toBe(before);
      expect(
        await prisma.whatsAppEvidenceLegalHold.count({
          where: { tenantId: fixture.tenantId },
        }),
      ).toBe(1);
    });

    it('makes holds same-tenant, append-only and idempotent', async () => {
      const fixture = await createFixture({ export: false, retention: false });
      const inbox = await createInbox(fixture, {
        normalizedStatus: 'DELIVERED',
        processingState: 'PROCESSED',
      });
      const input = {
        webhookInboxId: inbox.id,
        sourceReference: 'synthetic:p8c-hold-idempotent',
      };
      const first = await lifecycle.placeLegalHold(fixture.context, input);
      const repeated = await lifecycle.placeLegalHold(fixture.context, input);

      expect(first).toMatchObject({ created: true, status: 'ACTIVE' });
      expect(repeated).toMatchObject({
        created: false,
        holdId: first.holdId,
        requestId: first.requestId,
      });
      expect(
        await prisma.whatsAppEvidenceLegalHold.count({
          where: { tenantId: fixture.tenantId, webhookInboxId: inbox.id },
        }),
      ).toBe(1);
      expect(JSON.stringify(first)).not.toContain(input.sourceReference);
      await expect(
        prisma.whatsAppEvidenceLegalHold.update({
          where: { id: first.holdId },
          data: { sourceReference: 'synthetic:p8c-tamper-attempt' },
        }),
      ).rejects.toThrow();
      const immutableHold = await prisma.whatsAppEvidenceLegalHold.findUnique({
        where: { id: first.holdId },
        select: { sourceReference: true },
      });
      expect(immutableHold?.sourceReference).toBe(input.sourceReference);

      await expect(
        lifecycle.placeLegalHold(fixture.context, {
          ...input,
          sourceReference: 'synthetic:p8c-hold-conflict',
        }),
      ).rejects.toMatchObject({ status: 409 });
    });

    it('rejects a foreign-tenant evidence identifier without creating a hold', async () => {
      const owner = await createFixture({ export: false, retention: false });
      const other = await createFixture({ export: false, retention: false });
      const otherInbox = await createInbox(other, {
        normalizedStatus: 'DELIVERED',
        processingState: 'PROCESSED',
      });

      await expect(
        lifecycle.placeLegalHold(owner.context, {
          webhookInboxId: otherInbox.id,
          sourceReference: 'synthetic:p8c-foreign-hold',
        }),
      ).rejects.toMatchObject({ status: 404 });
      expect(
        await prisma.whatsAppEvidenceLegalHold.count({
          where: { webhookInboxId: otherInbox.id },
        }),
      ).toBe(0);
    });
  },
);

async function createFixture(options: {
  export: boolean;
  retention: boolean;
}): Promise<Fixture> {
  const tenantId = randomUUID();
  const adminId = randomUUID();
  const integrationId = randomUUID();
  await prisma.tenant.create({
    data: { id: tenantId, name: `p8c-${tenantId.slice(0, 8)}` },
  });
  await prisma.user.create({
    data: {
      id: adminId,
      tenantId,
      username: `p8c-${adminId.slice(0, 8)}`,
      role: UserRole.ADMIN,
    },
  });
  await prisma.whatsAppTenantIntegration.create({
    data: {
      id: integrationId,
      tenantId,
      wabaId: `synthetic-waba-${tenantId.slice(0, 8)}`,
      phoneNumberId: `synthetic-phone-${integrationId}`,
    },
  });

  const types: WhatsAppPolicyType[] = [WhatsAppPolicyType.OPERATIONS_ACCESS];
  if (options.export) types.push(WhatsAppPolicyType.EVIDENCE_EXPORT);
  if (options.retention) types.push(WhatsAppPolicyType.RETENTION);
  for (const policyType of types) {
    await prisma.whatsAppPolicyApproverGrant.create({
      data: {
        id: randomUUID(),
        approverTenantId: tenantId,
        approverUserId: adminId,
        policyType,
        scopeType: WhatsAppPolicyScopeType.TENANT,
        scopeKey: `TENANT:${tenantId}`,
        scopeTenantId: tenantId,
        validFrom: new Date(Date.now() - 60_000),
        sourceReference: 'synthetic:p8c-approver-grant',
        provisionedByReference: 'synthetic:p8c-test-provisioner',
      },
    });
  }

  const fixture: Fixture = {
    tenantId,
    adminId,
    integrationId,
    context: {
      session: {} as AuthContext['session'],
      user: {
        id: adminId,
        tenantId,
        role: UserRole.ADMIN,
      } as AuthContext['user'],
    },
  };
  await policyService.approve(fixture.context, {
    policyType: WhatsAppPolicyType.OPERATIONS_ACCESS,
    scopeType: WhatsAppPolicyScopeType.TENANT,
    version: `synthetic-operators-${tenantId.slice(0, 8)}`,
    policyDocument: { operatorUserIds: [adminId] },
    sourceReference: 'synthetic:p8c-ops-approval',
    reasonCode: 'SYNTHETIC_TEST_APPROVAL',
    expectedCurrentVersion: null,
  });
  if (options.export) {
    await policyService.approve(fixture.context, {
      policyType: WhatsAppPolicyType.EVIDENCE_EXPORT,
      scopeType: WhatsAppPolicyScopeType.TENANT,
      version: `synthetic-export-${tenantId.slice(0, 8)}`,
      policyDocument: { enabled: true },
      sourceReference: 'synthetic:p8c-export-approval',
      reasonCode: 'SYNTHETIC_TEST_APPROVAL',
      expectedCurrentVersion: null,
    });
  }
  if (options.retention) {
    await policyService.approve(fixture.context, {
      policyType: WhatsAppPolicyType.RETENTION,
      scopeType: WhatsAppPolicyScopeType.TENANT,
      version: `synthetic-retention-${tenantId.slice(0, 8)}`,
      policyDocument: { minimumAgeMs: 1_000 },
      sourceReference: 'synthetic:p8c-retention-approval',
      reasonCode: 'SYNTHETIC_TEST_APPROVAL',
      expectedCurrentVersion: null,
    });
  }
  return fixture;
}

async function createInbox(
  fixture: Fixture,
  input: {
    normalizedStatus: string;
    processingState: string;
    receivedAt?: Date;
  },
) {
  return prisma.whatsAppWebhookInbox.create({
    data: {
      tenantId: fixture.tenantId,
      integrationId: fixture.integrationId,
      deduplicationKey: `synthetic-p8c-${randomUUID()}`,
      normalizedStatus: input.normalizedStatus,
      receivedAt: input.receivedAt,
      authenticated: true,
      processingState: input.processingState,
    },
  });
}
