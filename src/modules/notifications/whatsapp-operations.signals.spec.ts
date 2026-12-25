import {
  WHATSAPP_OPERATIONS_SIGNAL_NAMES,
  WhatsAppOperationsSignals,
} from './whatsapp-operations.signals';

describe('WhatsAppOperationsSignals', () => {
  it('uses fixed-cardinality counters without caller-provided labels', () => {
    const signals = new WhatsAppOperationsSignals();
    signals.increment('webhook.signature_rejected');
    signals.increment('webhook.signature_rejected', 2);
    signals.increment('webhook.worker_conflict', 2);
    signals.increment('webhook.worker_processed', Number.POSITIVE_INFINITY);

    const snapshot = signals.snapshot();

    expect(snapshot.scope).toBe('process-local');
    expect(snapshot.counters['webhook.signature_rejected']).toBe(3);
    expect(snapshot.counters['webhook.worker_processed']).toBe(0);
    expect(snapshot.counters['webhook.worker_conflict']).toBe(2);
    expect(Object.keys(snapshot.counters).sort()).toEqual(
      [...WHATSAPP_OPERATIONS_SIGNAL_NAMES].sort(),
    );
  });
});
