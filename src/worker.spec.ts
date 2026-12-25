jest.mock('./database/prisma.service', () => ({
  PrismaService: jest.fn(),
}));

jest.mock('./jobs/sms.provider.factory', () => ({
  createSmsProvider: jest.fn(),
}));

jest.mock('./jobs/outbox-worker.runtime', () => ({
  loadWorkerConfig: jest.fn(),
  OutboxWorkerRuntime: jest.fn().mockImplementation(() => ({
    start: jest.fn(),
    stop: jest.fn(),
  })),
}));

jest.mock('./jobs/approval-expiry.worker', () => ({
  ApprovalExpiryWorkerRuntime: jest.fn().mockImplementation(() => ({
    start: jest.fn(),
    stop: jest.fn(),
  })),
}));

jest.mock('./jobs/credit-expiry.worker', () => ({
  CreditExpiryWorkerRuntime: jest.fn().mockImplementation(() => ({
    start: jest.fn(),
    stop: jest.fn(),
  })),
  loadCreditExpiryWorkerConfig: jest.fn(),
}));

jest.mock('./jobs/report-materialization.worker', () => ({
  ReportMaterializationWorkerRuntime: jest.fn().mockImplementation(() => ({
    start: jest.fn(),
    stop: jest.fn(),
  })),
  loadReportMaterializationWorkerConfig: jest.fn(),
}));

jest.mock('./jobs/pilot-operations-history.worker', () => ({
  PilotOperationsHistoryWorkerRuntime: jest.fn().mockImplementation(() => ({
    start: jest.fn(),
    stop: jest.fn(),
  })),
}));

jest.mock('./common/observability/sentry', () => ({
  initializeSentryIfConfigured: jest.fn(),
}));

import { PrismaService } from './database/prisma.service';
import { initializeSentryIfConfigured } from './common/observability/sentry';
import { createSmsProvider } from './jobs/sms.provider.factory';
import {
  loadWorkerConfig,
  OutboxWorkerRuntime,
} from './jobs/outbox-worker.runtime';
import { loadCreditExpiryWorkerConfig } from './jobs/credit-expiry.worker';
import { loadReportMaterializationWorkerConfig } from './jobs/report-materialization.worker';
import { FraudService } from './modules/fraud/fraud.service';
import { bootstrap } from './worker';

describe('worker bootstrap', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('passes the constructed fraud processor to the outbox runtime', async () => {
    const prisma = {
      $connect: jest.fn().mockResolvedValue(undefined),
      $disconnect: jest.fn().mockResolvedValue(undefined),
    };
    jest.mocked(PrismaService).mockImplementation(() => prisma as never);
    jest.mocked(loadWorkerConfig).mockReturnValue({} as never);
    jest.mocked(loadCreditExpiryWorkerConfig).mockReturnValue({} as never);
    jest
      .mocked(loadReportMaterializationWorkerConfig)
      .mockReturnValue({} as never);
    jest.mocked(createSmsProvider).mockReturnValue({} as never);

    const originalSigintListeners = new Set(process.listeners('SIGINT'));
    const originalSigtermListeners = new Set(process.listeners('SIGTERM'));
    const stdoutWrite = jest
      .spyOn(process.stdout, 'write')
      .mockImplementation(() => true);

    try {
      await bootstrap();

      const outboxRuntime = jest.mocked(OutboxWorkerRuntime);
      expect(outboxRuntime).toHaveBeenCalledTimes(1);
      expect(outboxRuntime.mock.calls[0]?.[5]).toBeInstanceOf(FraudService);
      expect(prisma.$connect).toHaveBeenCalledTimes(1);
    } finally {
      stdoutWrite.mockRestore();
      for (const listener of process.listeners('SIGINT')) {
        if (!originalSigintListeners.has(listener)) {
          process.removeListener('SIGINT', listener);
        }
      }
      for (const listener of process.listeners('SIGTERM')) {
        if (!originalSigtermListeners.has(listener)) {
          process.removeListener('SIGTERM', listener);
        }
      }
    }
  });

  it('initializes Sentry before the worker runtime and still creates the SMS provider before Prisma', async () => {
    const originalProviderMode = process.env.SMS_PROVIDER_MODE;
    const originalProviderVendor = process.env.SMS_PROVIDER_VENDOR;
    const originalTermiiSenderId = process.env.TERMII_SENDER_ID;
    process.env.SMS_PROVIDER_MODE = 'deterministic';
    process.env.SMS_PROVIDER_VENDOR = 'ebulksms';
    process.env.TERMII_SENDER_ID = 'ShopCity';

    try {
      jest.mocked(createSmsProvider).mockImplementation(() => {
        throw new Error('sms provider failed');
      });

      await expect(bootstrap()).rejects.toThrow('sms provider failed');
      expect(initializeSentryIfConfigured).toHaveBeenCalledWith(process.env, {
        runtime: 'worker',
      });
      expect(PrismaService).not.toHaveBeenCalled();
    } finally {
      if (originalProviderMode === undefined) {
        delete process.env.SMS_PROVIDER_MODE;
      } else {
        process.env.SMS_PROVIDER_MODE = originalProviderMode;
      }
      if (originalProviderVendor === undefined) {
        delete process.env.SMS_PROVIDER_VENDOR;
      } else {
        process.env.SMS_PROVIDER_VENDOR = originalProviderVendor;
      }
      if (originalTermiiSenderId === undefined) {
        delete process.env.TERMII_SENDER_ID;
      } else {
        process.env.TERMII_SENDER_ID = originalTermiiSenderId;
      }
    }
  });
});
