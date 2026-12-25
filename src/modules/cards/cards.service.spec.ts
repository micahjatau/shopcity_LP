import { BadRequestException, ConflictException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { CardStatus, CustomerStatus } from '@prisma/client';
import { encodeCursor } from '../../common/pagination/cursor-pagination';
import { CardsService } from './cards.service';

describe('CardsService', () => {
  it('requires an idempotency key for card creation', async () => {
    const service = new CardsService({} as never, auditStub() as never);

    await expect(
      service.createCard(
        'tenant-id',
        actorStub(),
        { customerId: 'customer-id', serialNumber: 'CARD-1' },
        undefined,
      ),
    ).rejects.toThrow('Idempotency-Key header is required');
  });

  it('requires an idempotency key for card replacement and status changes', async () => {
    const service = new CardsService({} as never, auditStub() as never);

    await expect(
      service.replaceCard(
        'tenant-id',
        actorStub(),
        'card-id',
        { serialNumber: 'CARD-2' },
        undefined,
      ),
    ).rejects.toThrow('Idempotency-Key header is required');
    await expect(
      service.updateStatus(
        'tenant-id',
        actorStub(),
        'card-id',
        'BLOCKED',
        undefined,
      ),
    ).rejects.toThrow('Idempotency-Key header is required');
  });

  it('replays a completed card status mutation without touching the card', async () => {
    const prisma = {
      idempotencyRecord: {
        deleteMany: jest.fn().mockResolvedValue(undefined),
        findUnique: jest.fn().mockResolvedValue({
          requestHash: createHash('sha256')
            .update(
              JSON.stringify({
                tenantId: 'tenant-id',
                actorId: 'user-id',
                cardId: 'card-id',
                status: 'BLOCKED',
              }),
            )
            .digest('hex'),
          responseJson: { id: 'card-id', status: CardStatus.BLOCKED },
        }),
      },
      card: { findFirst: jest.fn() },
    };
    const service = new CardsService(prisma as never, auditStub() as never);

    await expect(
      service.updateStatus(
        'tenant-id',
        actorStub(),
        'card-id',
        'BLOCKED',
        'status-key',
      ),
    ).resolves.toEqual({ id: 'card-id', status: CardStatus.BLOCKED });
    expect(prisma.card.findFirst).not.toHaveBeenCalled();
  });

  it('rejects a changed payload for a reused card mutation key', async () => {
    const prisma = {
      idempotencyRecord: {
        deleteMany: jest.fn().mockResolvedValue(undefined),
        findUnique: jest.fn().mockResolvedValue({
          requestHash: 'different-request-hash',
          responseJson: null,
        }),
      },
    };
    const service = new CardsService(prisma as never, auditStub() as never);

    await expect(
      service.updateStatus(
        'tenant-id',
        actorStub(),
        'card-id',
        'BLOCKED',
        'status-key',
      ),
    ).rejects.toHaveProperty('response.code', 'IDEMPOTENCY_CONFLICT');
  });

  it('returns a minimized management card for any lifecycle status using tenant-scoped canonical matching', async () => {
    const statuses = [
      CardStatus.ACTIVE,
      CardStatus.BLOCKED,
      CardStatus.REPLACED,
    ];
    for (const status of statuses) {
      const prisma = {
        card: {
          findMany: jest.fn().mockResolvedValue([
            {
              id: 'card-id',
              barcodeValue: 'CARD-1',
              status,
              issuedAt: new Date('2025-01-01T00:00:00Z'),
              blockedAt: null,
              replacedAt: null,
              replacedByCardId: null,
              customer: {
                id: 'customer-id',
                fullName: 'Ada Customer',
                status: CustomerStatus.ACTIVE,
              },
            },
          ]),
        },
      };
      const service = new CardsService(prisma as never, auditStub() as never);

      await expect(
        service.lookupManagementCard('tenant-id', ' card-1 '),
      ).resolves.toEqual({
        id: 'card-id',
        serialNumber: 'CARD-1',
        status,
        issuedAt: new Date('2025-01-01T00:00:00Z'),
        blockedAt: null,
        replacedAt: null,
        replacedByCardId: null,
        customer: {
          id: 'customer-id',
          fullName: 'Ada Customer',
          status: CustomerStatus.ACTIVE,
        },
      });
      expect(prisma.card.findMany).toHaveBeenCalledWith({
        where: {
          tenantId: 'tenant-id',
          barcodeValue: { equals: 'CARD-1', mode: 'insensitive' },
        },
        select: {
          id: true,
          barcodeValue: true,
          status: true,
          issuedAt: true,
          blockedAt: true,
          replacedAt: true,
          replacedByCardId: true,
          customer: {
            select: { id: true, fullName: true, status: true },
          },
        },
      });
      expect(
        JSON.stringify(
          await service.lookupManagementCard('tenant-id', 'CARD-1'),
        ),
      ).not.toMatch(/phone|email|balance|tenant|actor/i);
    }
  });

  it('fails closed for missing or ambiguous management card matches', async () => {
    const prisma = {
      card: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([{ id: 'one' }, { id: 'two' }]),
      },
    };
    const service = new CardsService(prisma as never, auditStub() as never);

    await expect(
      service.lookupManagementCard('tenant-id', 'CARD-1'),
    ).rejects.toThrow('Card not found');
    await expect(
      service.lookupManagementCard('tenant-id', 'CARD-1'),
    ).rejects.toThrow('Card not found');
    expect(prisma.card.findMany).toHaveBeenCalledTimes(2);
  });

  it('lists all tenant-scoped issued lifecycle statuses with a minimal paginated projection', async () => {
    const issuedAt = new Date('2025-01-01T00:00:00.000Z');
    const prisma = {
      card: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'internal-id-2',
            barcodeValue: 'CARD-2',
            status: CardStatus.BLOCKED,
            issuedAt,
            customer: { id: 'customer-2', fullName: 'Ada Customer' },
          },
          {
            id: 'card-1',
            barcodeValue: 'CARD-1',
            status: CardStatus.ACTIVE,
            issuedAt,
            customer: { id: 'customer-1', fullName: 'Grace Customer' },
          },
        ]),
      },
    };
    const service = new CardsService(prisma as never, auditStub() as never);

    const page = await service.listIssuedManagementCards('tenant-id', {
      limit: 1,
    });

    expect(page.items).toEqual([
      {
        cardNumber: 'CARD-2',
        status: CardStatus.BLOCKED,
        issuedAt,
        customer: { id: 'customer-2', fullName: 'Ada Customer' },
      },
    ]);
    expect(page.hasMore).toBe(true);
    expect(page.nextCursor).toBeTruthy();
    expect(JSON.stringify(page)).not.toMatch(
      /internal-id-2|tenant|phone|email|balance/i,
    );
    expect(prisma.card.findMany).toHaveBeenCalledWith({
      where: {
        tenantId: 'tenant-id',
        status: {
          in: [CardStatus.ACTIVE, CardStatus.BLOCKED, CardStatus.REPLACED],
        },
      },
      orderBy: [{ issuedAt: 'desc' }, { id: 'desc' }],
      take: 2,
      select: {
        id: true,
        barcodeValue: true,
        status: true,
        issuedAt: true,
        customer: { select: { id: true, fullName: true } },
      },
    });
  });

  it('applies search, status, and inclusive issue-date filters before pagination', async () => {
    const prisma = { card: { findMany: jest.fn().mockResolvedValue([]) } };
    const service = new CardsService(prisma as never, auditStub() as never);

    await service.listIssuedManagementCards(
      'tenant-id',
      { limit: 25 },
      {
        search: ' Ada ',
        status: CardStatus.REPLACED,
        issuedFrom: '2025-01-02',
        issuedTo: '2025-01-03',
      },
    );

    expect(prisma.card.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tenantId: 'tenant-id',
          status: CardStatus.REPLACED,
          OR: [
            { barcodeValue: { contains: 'Ada', mode: 'insensitive' } },
            {
              customer: {
                is: {
                  fullName: { contains: 'Ada', mode: 'insensitive' },
                },
              },
            },
          ],
          issuedAt: {
            gte: new Date('2025-01-01T23:00:00.000Z'),
            lt: new Date('2025-01-03T23:00:00.000Z'),
          },
        },
      }),
    );
  });

  it('rejects an issue-date range whose start follows its end', async () => {
    const service = new CardsService({} as never, auditStub() as never);

    await expect(
      service.listIssuedManagementCards(
        'tenant-id',
        { limit: 25 },
        { issuedFrom: '2025-02-01', issuedTo: '2025-01-01' },
      ),
    ).rejects.toThrow('Issued-card start date must not be after end date');
  });

  it('continues issued-card pages by issue timestamp and ID and rejects invalid timestamp cursors', async () => {
    const issuedAt = new Date('2025-01-01T00:00:00.000Z');
    const prisma = {
      card: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const service = new CardsService(prisma as never, auditStub() as never);

    await service.listIssuedManagementCards('tenant-id', {
      limit: 25,
      cursor: encodeCursor('last-card-id', issuedAt),
    });
    expect(prisma.card.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tenantId: 'tenant-id',
          status: {
            in: [CardStatus.ACTIVE, CardStatus.BLOCKED, CardStatus.REPLACED],
          },
          AND: [
            {
              OR: [
                { issuedAt: { lt: issuedAt } },
                { issuedAt, id: { lt: 'last-card-id' } },
              ],
            },
          ],
        },
        orderBy: [{ issuedAt: 'desc' }, { id: 'desc' }],
      }),
    );
    await expect(
      service.listIssuedManagementCards('tenant-id', {
        limit: 25,
        cursor: encodeCursor('card-id', 'not-a-date'),
      }),
    ).rejects.toThrow('Issued-card cursor is invalid');
  });

  it('returns card lookup without nested customer PII', async () => {
    const prisma = {
      card: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'card-id',
          tenantId: 'tenant-id',
          customerId: 'customer-id',
          barcodeValue: 'CARD-1',
          status: CardStatus.ACTIVE,
          customer: {
            id: 'customer-id',
            fullName: 'Ada Customer',
            phoneE164: '+2348012345678',
            email: 'customer@example.com',
            isStaff: false,
            status: CustomerStatus.ACTIVE,
          },
        }),
      },
    };
    const service = new CardsService(
      prisma as never,
      auditStub() as never,
      activeBalanceStub(2_500n) as never,
    );

    await expect(service.lookupCard('tenant-id', 'CARD-1')).resolves.toEqual({
      id: 'card-id',
      tenantId: 'tenant-id',
      customerId: 'customer-id',
      status: CardStatus.ACTIVE,
      serialNumber: 'CARD-1',
      customer: {
        customerId: 'customer-id',
        fullName: 'Ada Customer',
        maskedPhone: '+234801* *** 5678',
        cardStatus: CardStatus.ACTIVE,
        isStaff: false,
        earningEligible: true,
        eligibilityReason: null,
        availableBalanceKobo: 2_500,
      },
    });
  });

  it('replays a completed card replacement without touching card state', async () => {
    const response = { id: 'card-new', serialNumber: 'CARD-NEW' };
    const prisma = {
      idempotencyRecord: {
        deleteMany: jest.fn().mockResolvedValue(undefined),
        findUnique: jest.fn().mockResolvedValue({
          requestHash: createHash('sha256')
            .update(
              JSON.stringify({
                tenantId: 'tenant-id',
                actorId: 'user-id',
                cardId: 'card-old',
                serialNumber: 'CARD-NEW',
              }),
            )
            .digest('hex'),
          responseJson: response,
        }),
      },
      card: { findFirst: jest.fn() },
    };
    const service = new CardsService(prisma as never, auditStub() as never);

    await expect(
      service.replaceCard(
        'tenant-id',
        actorStub(),
        'card-old',
        { serialNumber: ' card-new ' },
        'replace-key',
      ),
    ).resolves.toEqual(response);
    expect(prisma.card.findFirst).not.toHaveBeenCalled();
  });

  it('canonicalizes replacement serials and queues one replacement SMS', async () => {
    const newCard = {
      id: 'card-new',
      tenantId: 'tenant-id',
      customerId: 'customer-id',
      barcodeValue: 'CARD-NEW',
      status: CardStatus.ACTIVE,
    };
    const tx = {
      idempotencyRecord: {
        create: jest.fn().mockResolvedValue(undefined),
        update: jest.fn().mockResolvedValue(undefined),
      },
      card: {
        findFirst: jest.fn().mockResolvedValue(null),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        create: jest.fn().mockResolvedValue(newCard),
        update: jest.fn().mockResolvedValue(undefined),
      },
      outboxEvent: {
        create: jest
          .fn()
          .mockResolvedValueOnce({ id: 'sms-event' })
          .mockResolvedValueOnce({ id: 'fraud-event' }),
      },
      smsMessage: { create: jest.fn().mockResolvedValue({ id: 'sms-1' }) },
    };
    const prisma = {
      idempotencyRecord: {
        deleteMany: jest.fn().mockResolvedValue(undefined),
        findUnique: jest.fn().mockResolvedValue(null),
      },
      card: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'card-old',
          tenantId: 'tenant-id',
          customerId: 'customer-id',
          status: CardStatus.ACTIVE,
          customer: {
            status: CustomerStatus.ACTIVE,
            branchId: 'branch-id',
            phoneE164: '+2348012345678',
          },
        }),
      },
      customer: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'customer-id',
          branchId: 'branch-id',
          status: CustomerStatus.ACTIVE,
          phoneE164: '+2348012345678',
        }),
      },
      $transaction: jest.fn(
        async (callback: (client: typeof tx) => Promise<unknown>) =>
          callback(tx),
      ),
    };
    const service = new CardsService(prisma as never, auditStub() as never);

    await expect(
      service.replaceCard(
        'tenant-id',
        actorStub(),
        'card-old',
        { serialNumber: ' card-new ' },
        'replace-key',
      ),
    ).resolves.toMatchObject({ serialNumber: 'CARD-NEW' });

    expect(tx.smsMessage.create).toHaveBeenCalledTimes(1);
    const smsCall = tx.smsMessage.create.mock.calls[0] as unknown as [
      {
        data: { template: string; phoneE164: string };
      },
    ];
    expect(smsCall[0].data).toMatchObject({
      template: 'card-replaced',
      phoneE164: '+2348012345678',
    });
    expect(tx.outboxEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        aggregateType: 'card',
        aggregateId: 'card-new',
        eventType: 'fraud.evaluate',
        payload: expect.objectContaining({
          kind: 'card.replaced',
          customerId: 'customer-id',
          cardId: 'card-new',
        }) as Record<string, unknown>,
      }) as Record<string, unknown>,
    });
  });

  it('routes card replacement without SMS rows when P3-D is enabled', async () => {
    const newCard = {
      id: 'card-new',
      tenantId: 'tenant-id',
      customerId: 'customer-id',
      barcodeValue: 'CARD-NEW',
      status: CardStatus.ACTIVE,
    };
    const tx = {
      idempotencyRecord: {
        create: jest.fn().mockResolvedValue(undefined),
        update: jest.fn().mockResolvedValue(undefined),
      },
      card: {
        findFirst: jest.fn().mockResolvedValue(null),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        create: jest.fn().mockResolvedValue(newCard),
        update: jest.fn().mockResolvedValue(undefined),
      },
      outboxEvent: {
        create: jest.fn().mockResolvedValue({ id: 'fraud-event' }),
      },
      smsMessage: { create: jest.fn() },
    };
    const prisma = {
      idempotencyRecord: {
        deleteMany: jest.fn().mockResolvedValue(undefined),
        findUnique: jest.fn().mockResolvedValue(null),
      },
      card: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'card-old',
          tenantId: 'tenant-id',
          customerId: 'customer-id',
          status: CardStatus.ACTIVE,
          customer: {
            status: CustomerStatus.ACTIVE,
            branchId: 'branch-id',
            phoneE164: '+2348012345678',
          },
        }),
      },
      customer: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'customer-id',
          branchId: 'branch-id',
          status: CustomerStatus.ACTIVE,
          phoneE164: '+2348012345678',
        }),
      },
      $transaction: jest.fn(
        async (callback: (client: typeof tx) => Promise<unknown>) =>
          callback(tx),
      ),
    };
    const producerRoutingService = {
      enabled: true,
      routeInTransaction: jest.fn().mockResolvedValue('route-1'),
    };
    const service = new CardsService(
      prisma as never,
      auditStub() as never,
      undefined,
      undefined,
      producerRoutingService as never,
    );

    await expect(
      service.replaceCard(
        'tenant-id',
        actorStub(),
        'card-old',
        { serialNumber: 'CARD-NEW' },
        'p3d-replace-key',
      ),
    ).resolves.toMatchObject({ serialNumber: 'CARD-NEW' });

    expect(tx.smsMessage.create).not.toHaveBeenCalled();
    expect(tx.outboxEvent.create).toHaveBeenCalledTimes(1);
    const outboxCalls = tx.outboxEvent.create.mock.calls as unknown as Array<
      [{ data: { eventType: string } }]
    >;
    expect(outboxCalls[0]?.[0].data.eventType).toBe('fraud.evaluate');
    expect(producerRoutingService.routeInTransaction).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        tenantId: 'tenant-id',
        customerId: 'customer-id',
        notificationType: 'card-replaced',
        occurrenceId: 'card-new',
      }),
    );
  });

  it('does not queue replacement side effects when the replacement transaction fails', async () => {
    const tx = {
      idempotencyRecord: {
        create: jest.fn().mockResolvedValue(undefined),
        update: jest.fn(),
      },
      card: {
        findFirst: jest.fn().mockResolvedValue(null),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        create: jest
          .fn()
          .mockRejectedValue(new Error('serial persistence failed')),
        update: jest.fn(),
      },
      outboxEvent: { create: jest.fn() },
      smsMessage: { create: jest.fn() },
    };
    const prisma = {
      idempotencyRecord: {
        deleteMany: jest.fn().mockResolvedValue(undefined),
        findUnique: jest.fn().mockResolvedValue(null),
      },
      card: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'card-old',
          tenantId: 'tenant-id',
          customerId: 'customer-id',
          status: CardStatus.ACTIVE,
        }),
      },
      customer: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'customer-id',
          branchId: 'branch-id',
          status: CustomerStatus.ACTIVE,
          phoneE164: '+2348012345678',
        }),
      },
      $transaction: jest.fn(
        async (callback: (client: typeof tx) => Promise<unknown>) =>
          callback(tx),
      ),
    };
    const service = new CardsService(prisma as never, auditStub() as never);

    await expect(
      service.replaceCard(
        'tenant-id',
        actorStub(),
        'card-old',
        { serialNumber: 'CARD-NEW' },
        'rollback-key',
      ),
    ).rejects.toThrow('serial persistence failed');
    expect(tx.outboxEvent.create).not.toHaveBeenCalled();
    expect(tx.smsMessage.create).not.toHaveBeenCalled();
  });

  it('rejects status updates for replaced cards', async () => {
    const prisma = {
      card: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'card-id',
          tenantId: 'tenant-id',
          customerId: 'customer-id',
          status: CardStatus.REPLACED,
          customer: { status: CustomerStatus.ACTIVE },
        }),
      },
      $transaction: jest.fn(),
    };
    const service = new CardsService(prisma as never, auditStub() as never);

    await expect(
      service.updateStatus(
        'tenant-id',
        actorStub(),
        'card-id',
        'ACTIVE',
        'status-key',
      ),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('allows blocking an active card and records the audit event', async () => {
    const tx = {
      idempotencyRecord: {
        create: jest.fn().mockResolvedValue(undefined),
        update: jest.fn().mockResolvedValue(undefined),
      },
      card: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUnique: jest.fn().mockResolvedValue({
          id: 'card-id',
          tenantId: 'tenant-id',
          customerId: 'customer-id',
          status: CardStatus.BLOCKED,
          blockedAt: new Date('2026-07-19T00:00:00.000Z'),
        }),
      },
    };
    const prisma = {
      card: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'card-id',
          tenantId: 'tenant-id',
          customerId: 'customer-id',
          status: CardStatus.ACTIVE,
          customer: { status: CustomerStatus.ACTIVE },
        }),
      },
      $transaction: jest.fn(
        async (callback: (client: typeof tx) => Promise<unknown>) =>
          callback(tx),
      ),
    };
    const auditService = auditStub();
    const service = new CardsService(prisma as never, auditService as never);

    await expect(
      service.updateStatus(
        'tenant-id',
        actorStub(),
        'card-id',
        'BLOCKED',
        'status-key',
      ),
    ).resolves.toMatchObject({
      id: 'card-id',
      status: CardStatus.BLOCKED,
    });

    const updateManyCalls = tx.card.updateMany.mock.calls as Array<
      [
        {
          where: { id: string; tenantId: string; status: CardStatus };
          data: { status: CardStatus; blockedAt: Date };
        },
      ]
    >;
    const updateManyCall = updateManyCalls[0][0];

    expect(updateManyCall.where).toEqual({
      id: 'card-id',
      tenantId: 'tenant-id',
      status: CardStatus.ACTIVE,
    });
    expect(updateManyCall.data.status).toBe(CardStatus.BLOCKED);
    expect(updateManyCall.data.blockedAt).toBeInstanceOf(Date);
    expect(auditService.recordWithClient).toHaveBeenCalledWith(tx, {
      tenantId: 'tenant-id',
      actorId: 'user-id',
      action: 'card.status',
      entityType: 'card',
      entityId: 'card-id',
      metadata: { status: 'BLOCKED' },
    });
  });

  it('requires the customer to be active before reactivating a blocked card', async () => {
    const prisma = {
      card: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'card-id',
          tenantId: 'tenant-id',
          customerId: 'customer-id',
          status: CardStatus.BLOCKED,
          customer: { status: CustomerStatus.BLOCKED },
        }),
      },
      $transaction: jest.fn(),
    };
    const service = new CardsService(prisma as never, auditStub() as never);

    await expect(
      service.updateStatus(
        'tenant-id',
        actorStub(),
        'card-id',
        'ACTIVE',
        'status-key',
      ),
    ).rejects.toThrow('Customer is not active');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects a canonical replacement serial collision before blocking the old card', async () => {
    const tx = {
      idempotencyRecord: {
        create: jest.fn().mockResolvedValue(undefined),
      },
      card: {
        findFirst: jest.fn().mockResolvedValue({ id: 'other-card' }),
        updateMany: jest.fn(),
      },
    };
    const prisma = {
      idempotencyRecord: {
        deleteMany: jest.fn().mockResolvedValue(undefined),
        findUnique: jest.fn().mockResolvedValue(null),
      },
      card: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'card-old',
          tenantId: 'tenant-id',
          customerId: 'customer-id',
          status: CardStatus.ACTIVE,
        }),
      },
      customer: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'customer-id',
          status: CustomerStatus.ACTIVE,
          phoneE164: '+2348012345678',
        }),
      },
      $transaction: jest.fn(
        async (callback: (client: typeof tx) => Promise<unknown>) =>
          callback(tx),
      ),
    };
    const service = new CardsService(prisma as never, auditStub() as never);

    await expect(
      service.replaceCard(
        'tenant-id',
        actorStub(),
        'card-old',
        { serialNumber: ' card-new ' },
        'replace-key',
      ),
    ).rejects.toThrow('already assigned in this tenant');
    expect(tx.card.updateMany).not.toHaveBeenCalled();
  });

  it('fails when a stale card state loses a race inside the transaction', async () => {
    const tx = {
      idempotencyRecord: {
        create: jest.fn().mockResolvedValue(undefined),
        update: jest.fn().mockResolvedValue(undefined),
      },
      card: {
        findFirst: jest.fn().mockResolvedValue(null),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        findUnique: jest.fn(),
      },
    };
    const prisma = {
      card: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'card-id',
          tenantId: 'tenant-id',
          customerId: 'customer-id',
          status: CardStatus.ACTIVE,
          customer: { status: CustomerStatus.ACTIVE },
        }),
      },
      $transaction: jest.fn(
        async (callback: (client: typeof tx) => Promise<unknown>) =>
          callback(tx),
      ),
    };
    const service = new CardsService(prisma as never, auditStub() as never);

    await expect(
      service.updateStatus(
        'tenant-id',
        actorStub(),
        'card-id',
        'BLOCKED',
        'status-key',
      ),
    ).rejects.toThrow(ConflictException);
  });
});

function auditStub() {
  return {
    record: jest.fn().mockResolvedValue(undefined),
    recordWithClient: jest.fn().mockResolvedValue(undefined),
  };
}

function activeBalanceStub(balance: bigint) {
  return {
    getActiveBalanceKobo: jest.fn().mockResolvedValue(balance),
  };
}

function actorStub() {
  return {
    user: {
      id: 'user-id',
      tenantId: 'tenant-id',
      branchId: 'branch-id',
      username: 'admin@shopcity.local',
      role: 'ADMIN',
      status: 'ACTIVE',
    },
    session: {
      id: 'session-id',
      expiresAt: new Date('2026-07-19T00:00:00.000Z'),
    },
  } as never;
}
