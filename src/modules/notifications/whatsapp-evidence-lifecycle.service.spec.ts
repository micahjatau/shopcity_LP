import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { UserRole, WhatsAppPolicyType } from '@prisma/client';
import type { AuthContext } from '../../common/auth/session.types';
import { WhatsAppEvidenceLifecycleService } from './whatsapp-evidence-lifecycle.service';

const TENANT_ID = 'tenant-a';
const OPERATOR_ID = 'operator-a';
const INBOX_ID = '00000000-0000-4000-8000-000000000101';
const OTHER_INBOX_ID = '00000000-0000-4000-8000-000000000202';
const NOW = new Date('2027-01-01T10:00:00.000Z');

function context(
  tenantId = TENANT_ID,
  userId = OPERATOR_ID,
  role: UserRole = UserRole.ADMIN,
): AuthContext {
  return {
    session: {} as AuthContext['session'],
    user: { id: userId, tenantId, role } as AuthContext['user'],
  };
}

function harness() {
  const tx = {
    $queryRaw: jest.fn(),
    whatsAppWebhookInbox: {
      count: jest.fn().mockResolvedValue(0),
      findMany: jest.fn().mockResolvedValue([]),
      delete: jest.fn(),
      deleteMany: jest.fn(),
    },
    whatsAppEvidenceLegalHold: {
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn(),
    },
  };
  const prisma = {
    $transaction: jest.fn((callback: (client: unknown) => unknown) =>
      Promise.resolve(callback(tx)),
    ),
  };
  const policies = {
    assertOperatorInTransaction: jest.fn().mockResolvedValue(undefined),
    getEffectivePolicyForTenant: jest.fn().mockResolvedValue(null),
  };
  const audit = { recordWithClient: jest.fn().mockResolvedValue(undefined) };
  const service = new WhatsAppEvidenceLifecycleService(
    prisma as never,
    policies as never,
    audit as never,
  );
  return { service, tx, prisma, policies, audit };
}

describe('WhatsAppEvidenceLifecycleService', () => {
  it('exports only bounded redacted tenant-scoped fields under separate approval', async () => {
    const { service, tx, policies, audit } = harness();
    policies.getEffectivePolicyForTenant.mockResolvedValue({
      version: 'synthetic-export-v1',
      policyDocument: { enabled: true },
    });
    tx.$queryRaw.mockResolvedValue([{ databaseNow: NOW }]);
    tx.whatsAppWebhookInbox.count.mockResolvedValue(1);
    tx.whatsAppWebhookInbox.findMany.mockResolvedValue([
      {
        id: INBOX_ID,
        tenantId: TENANT_ID,
        integrationId: 'private-integration',
        messageId: 'private-message',
        providerMessageId: 'provider-private-id',
        normalizedStatus: 'UNSAFE PRIVATE STATUS',
        providerEventAt: NOW,
        receivedAt: NOW,
        authenticated: true,
        processingState: 'UNSAFE PRIVATE PROCESSING STATE',
        processedAt: NOW,
        safeProcessingErrorCategory: 'provider.unsafe free text',
        rawBody: 'private webhook payload',
      },
    ]);

    const result = await service.exportEvidence(context());

    expect(policies.assertOperatorInTransaction).toHaveBeenCalledWith(
      tx,
      context(),
    );
    expect(policies.getEffectivePolicyForTenant).toHaveBeenCalledWith(
      WhatsAppPolicyType.EVIDENCE_EXPORT,
      TENANT_ID,
      tx,
    );
    expect(tx.whatsAppWebhookInbox.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenantId: TENANT_ID },
        take: 100,
        select: expect.not.objectContaining({
          tenantId: true,
          integrationId: true,
          messageId: true,
          providerMessageId: true,
          deduplicationKey: true,
          rawBody: true,
        }) as never,
      }),
    );
    expect(result.records).toHaveLength(1);
    expect(result.records[0]).toMatchObject({
      recordReference: expect.stringMatching(/^[a-f0-9]{24}$/) as never,
      normalizedStatus: 'UNKNOWN',
      processingState: 'OTHER',
      safeProcessingErrorCategory: null,
      authenticated: true,
    });
    const serialized = JSON.stringify(result);
    expect(serialized).not.toMatch(
      /private-integration|private-message|provider-private-id|private webhook payload|tenant-a/i,
    );
    expect(audit.recordWithClient).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        tenantId: TENANT_ID,
        action: 'notification.whatsapp.evidence.exported',
        metadata: expect.objectContaining({
          exportPolicyVersion: 'synthetic-export-v1',
          redactionVersion: 'p8-evidence-v1',
          maximumRows: 100,
        }) as never,
      }),
    );
    expect(tx.whatsAppWebhookInbox.delete).not.toHaveBeenCalled();
    expect(tx.whatsAppWebhookInbox.deleteMany).not.toHaveBeenCalled();
  });

  it('rejects export before querying evidence when export approval is missing', async () => {
    const { service, tx } = harness();
    await expect(service.exportEvidence(context())).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(tx.whatsAppWebhookInbox.count).not.toHaveBeenCalled();
    expect(tx.whatsAppWebhookInbox.findMany).not.toHaveBeenCalled();
  });

  it('withholds retention candidate counts when no effective policy exists', async () => {
    const { service, tx, audit } = harness();
    tx.$queryRaw.mockResolvedValue([{ databaseNow: NOW }]);

    const result = await service.runRetentionDryRun(context());

    expect(result).toMatchObject({
      status: 'BLOCKED_NO_EFFECTIVE_POLICY',
      ageEligibleCount: null,
      heldCount: null,
      eligibleCount: null,
      deletionExecuted: false,
    });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(audit.recordWithClient).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        action: 'notification.whatsapp.retention.dry_run.blocked',
        metadata: expect.objectContaining({
          countsWithheld: true,
          deletionExecuted: false,
        }) as never,
      }),
    );
    expect(tx.whatsAppWebhookInbox.delete).not.toHaveBeenCalled();
    expect(tx.whatsAppWebhookInbox.deleteMany).not.toHaveBeenCalled();
  });

  it('withholds counts for an invalid effective retention policy', async () => {
    const { service, tx, policies } = harness();
    policies.getEffectivePolicyForTenant.mockResolvedValue({
      version: 'synthetic-invalid-retention',
      policyDocument: { minimumAgeMs: 0 },
    });
    tx.$queryRaw.mockResolvedValue([{ databaseNow: NOW }]);

    const result = await service.runRetentionDryRun(context());

    expect(result).toMatchObject({
      status: 'BLOCKED_INVALID_POLICY',
      ageEligibleCount: null,
      heldCount: null,
      eligibleCount: null,
      deletionExecuted: false,
    });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it('uses trusted time and subtracts held rows in a non-destructive dry run', async () => {
    const { service, tx, policies, audit } = harness();
    policies.getEffectivePolicyForTenant.mockResolvedValue({
      version: 'synthetic-retention-v1',
      policyDocument: { minimumAgeMs: 1_000 },
    });
    tx.$queryRaw
      .mockResolvedValueOnce([{ databaseNow: NOW }])
      .mockResolvedValueOnce([{ ageEligibleCount: 2n, heldCount: 1n }]);

    const result = await service.runRetentionDryRun(context());

    expect(policies.getEffectivePolicyForTenant).toHaveBeenCalledWith(
      WhatsAppPolicyType.RETENTION,
      TENANT_ID,
      tx,
    );
    expect(result).toMatchObject({
      status: 'READY',
      retentionPolicyVersion: 'synthetic-retention-v1',
      minimumAgeMs: 1_000,
      cutoffAt: new Date(NOW.getTime() - 1_000),
      ageEligibleCount: 2,
      heldCount: 1,
      eligibleCount: 1,
      deletionExecuted: false,
    });
    expect(audit.recordWithClient).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        action: 'notification.whatsapp.retention.dry_run.completed',
        metadata: expect.objectContaining({
          ageEligibleCount: 2,
          heldCount: 1,
          eligibleCount: 1,
          deletionExecuted: false,
        }) as never,
      }),
    );
    expect(tx.whatsAppWebhookInbox.delete).not.toHaveBeenCalled();
    expect(tx.whatsAppWebhookInbox.deleteMany).not.toHaveBeenCalled();
  });

  it('places an immutable same-tenant hold and does not expose its source reference', async () => {
    const { service, tx, audit } = harness();
    tx.$queryRaw
      .mockResolvedValueOnce([{ databaseNow: NOW }])
      .mockResolvedValueOnce([{ id: INBOX_ID }]);
    tx.whatsAppEvidenceLegalHold.create.mockResolvedValue({
      id: '00000000-0000-4000-8000-000000000303',
      placedAt: NOW,
      requestId: '00000000-0000-4000-8000-000000000304',
    });

    const result = await service.placeLegalHold(context(), {
      webhookInboxId: INBOX_ID,
      sourceReference: 'synthetic:hold-record-1',
    });

    expect(tx.whatsAppEvidenceLegalHold.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tenantId: TENANT_ID,
          webhookInboxId: INBOX_ID,
          placedByUserId: OPERATOR_ID,
          sourceReference: 'synthetic:hold-record-1',
        }) as never,
      }),
    );
    expect(result).toMatchObject({ status: 'ACTIVE', created: true });
    expect(JSON.stringify(audit.recordWithClient.mock.calls)).not.toContain(
      'synthetic:hold-record-1',
    );
    expect(audit.recordWithClient).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        action: 'notification.whatsapp.evidence.hold.placed',
        metadata: expect.objectContaining({
          reasonCode: 'LEGAL_HOLD',
        }) as never,
      }),
    );
  });

  it('returns an identical active hold idempotently and rejects a conflicting reference', async () => {
    const { service, tx, audit } = harness();
    tx.$queryRaw
      .mockResolvedValueOnce([{ databaseNow: NOW }])
      .mockResolvedValueOnce([{ id: INBOX_ID }])
      .mockResolvedValueOnce([{ databaseNow: NOW }])
      .mockResolvedValueOnce([{ id: INBOX_ID }]);
    tx.whatsAppEvidenceLegalHold.findUnique.mockResolvedValue({
      id: '00000000-0000-4000-8000-000000000303',
      sourceReference: 'synthetic:hold-record-1',
      placedAt: NOW,
      requestId: '00000000-0000-4000-8000-000000000304',
    });

    await expect(
      service.placeLegalHold(context(), {
        webhookInboxId: INBOX_ID,
        sourceReference: 'synthetic:hold-record-1',
      }),
    ).resolves.toMatchObject({ created: false, status: 'ACTIVE' });
    expect(audit.recordWithClient).not.toHaveBeenCalled();

    await expect(
      service.placeLegalHold(context(), {
        webhookInboxId: INBOX_ID,
        sourceReference: 'synthetic:hold-record-2',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects a missing or cross-tenant record without creating a hold', async () => {
    const { service, tx } = harness();
    tx.$queryRaw
      .mockResolvedValueOnce([{ databaseNow: NOW }])
      .mockResolvedValueOnce([]);

    await expect(
      service.placeLegalHold(context(), {
        webhookInboxId: OTHER_INBOX_ID,
        sourceReference: 'synthetic:cross-tenant',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.whatsAppEvidenceLegalHold.create).not.toHaveBeenCalled();
  });

  it('rejects a non-admin operator before reading evidence', async () => {
    const { service, tx, policies } = harness();
    policies.assertOperatorInTransaction.mockRejectedValue(
      new ForbiddenException(),
    );

    await expect(
      service.exportEvidence(context(TENANT_ID, 'cashier-a', UserRole.CASHIER)),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.whatsAppWebhookInbox.count).not.toHaveBeenCalled();
    expect(tx.whatsAppWebhookInbox.findMany).not.toHaveBeenCalled();
  });
});
