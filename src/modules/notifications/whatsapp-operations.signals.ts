import { Injectable, Module } from '@nestjs/common';

export const WHATSAPP_OPERATIONS_SIGNAL_NAMES = [
  'webhook.signature_rejected',
  'webhook.rate_limited',
  'webhook.concurrency_rejected',
  'webhook.concurrency_configuration_mismatch',
  'webhook.concurrency_lease_lost',
  'webhook.pending_capacity_rejected',
  'webhook.retained_capacity_rejected',
  'webhook.committed',
  'webhook.quarantined',
  'webhook.worker_processed',
  'webhook.worker_unresolved',
  'webhook.worker_conflict',
  'webhook.worker_invoked',
  'webhook.worker_invocation_failed',
  'webhook.worker_audit_failed',
  'webhook.dependency_failure',
  'webhook.alert_log_written',
  'webhook.alert_log_failed',
  'webhook.alert_dependency_failure',
  'control.changed',
  'submission.accepted',
  'submission.confirmed_non_submission',
  'submission.outcome_unknown',
] as const;

export type WhatsAppOperationsSignalName =
  (typeof WHATSAPP_OPERATIONS_SIGNAL_NAMES)[number];

export type WhatsAppOperationsSignalSnapshot = Readonly<{
  scope: 'process-local';
  counters: Readonly<Record<WhatsAppOperationsSignalName, number>>;
}>;

/** Fixed-cardinality counters only. No tenant, customer, message, phone or payload labels. */
@Injectable()
export class WhatsAppOperationsSignals {
  private readonly counters = Object.fromEntries(
    WHATSAPP_OPERATIONS_SIGNAL_NAMES.map((name) => [name, 0]),
  ) as Record<WhatsAppOperationsSignalName, number>;

  increment(name: WhatsAppOperationsSignalName, amount = 1): void {
    if (!Number.isSafeInteger(amount) || amount <= 0) return;
    this.counters[name] += amount;
  }

  snapshot(): WhatsAppOperationsSignalSnapshot {
    return {
      scope: 'process-local',
      counters: { ...this.counters },
    };
  }
}

@Module({
  providers: [WhatsAppOperationsSignals],
  exports: [WhatsAppOperationsSignals],
})
export class WhatsAppOperationsSignalsModule {}
