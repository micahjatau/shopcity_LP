import {
  InMemoryWhatsAppCapacityAlertSink,
  InMemoryWhatsAppCapacityAlertStateStore,
  WhatsAppCapacityAlertCoordinator,
} from './whatsapp-capacity-alerts';
import type {
  WhatsAppCapacityAlert,
  WhatsAppCapacityAlertSink,
  WhatsAppCapacityAlertStateStore,
} from './whatsapp-capacity-alerts';
import { WhatsAppOperationsSignals } from './whatsapp-operations.signals';

const base = {
  tenantId: 'tenant-synthetic',
  integrationId: 'integration-synthetic',
  policyVersion: 'capacity-v1',
  pendingCount: 0,
  retainedCount: 0,
  pendingLimit: 100,
  retainedLimit: 500,
  pendingPercent: 0,
  retainedPercent: 0,
} as const;

function coordinator(
  stateStore: WhatsAppCapacityAlertStateStore,
  sink: WhatsAppCapacityAlertSink,
  signals = new WhatsAppOperationsSignals(),
) {
  return new WhatsAppCapacityAlertCoordinator(stateStore, sink, signals);
}

describe('WhatsAppCapacityAlertCoordinator', () => {
  it('persists current state and publishes only a transition', async () => {
    const stateStore = new InMemoryWhatsAppCapacityAlertStateStore();
    const sink = new InMemoryWhatsAppCapacityAlertSink();
    const signals = new WhatsAppOperationsSignals();
    const alerts = coordinator(stateStore, sink, signals);

    await alerts.observe({ ...base, state: 'NORMAL' });
    await alerts.observe({ ...base, state: 'NORMAL' });
    await alerts.observe({
      ...base,
      state: 'WARNING',
      pendingCount: 85,
      pendingPercent: 85,
    });
    await alerts.observe({
      ...base,
      state: 'WARNING',
      pendingCount: 90,
      pendingPercent: 90,
    });

    expect(sink.alerts).toHaveLength(1);
    expect(sink.alerts[0]).toMatchObject({
      state: 'WARNING',
      tenantId: 'tenant-synthetic',
      integrationId: 'integration-synthetic',
    });
    expect(sink.alerts[0]?.idempotencyKey).toContain(':1:WARNING');
    expect(JSON.stringify(sink.alerts)).not.toMatch(/phone|customer|payload/i);
    expect(signals.snapshot().counters['webhook.alert_log_written']).toBe(1);
  });

  it('serializes observations across coordinator instances', async () => {
    const published: WhatsAppCapacityAlert[] = [];
    const sink: WhatsAppCapacityAlertSink = {
      publish: (alert) => {
        published.push(alert);
        return Promise.resolve();
      },
    };
    const stateStore = new InMemoryWhatsAppCapacityAlertStateStore();
    const signals = new WhatsAppOperationsSignals();
    const first = coordinator(stateStore, sink, signals);
    const restarted = coordinator(stateStore, sink, signals);
    const warning = {
      ...base,
      state: 'WARNING' as const,
      pendingCount: 85,
      pendingPercent: 85,
    };

    await Promise.all([first.observe(warning), restarted.observe(warning)]);

    expect(published).toHaveLength(1);
    expect(signals.snapshot().counters['webhook.alert_log_written']).toBe(1);
  });

  it('keeps state durable when the supplementary log sink fails', async () => {
    const stateStore = new InMemoryWhatsAppCapacityAlertStateStore();
    const sink = new InMemoryWhatsAppCapacityAlertSink();
    sink.failuresRemaining = 1;
    const signals = new WhatsAppOperationsSignals();
    const warning = {
      ...base,
      state: 'WARNING' as const,
      pendingCount: 85,
      pendingPercent: 85,
    };

    await coordinator(stateStore, sink, signals).observe(warning);
    await coordinator(stateStore, sink, signals).observe(warning);

    expect(sink.alerts).toHaveLength(0);
    expect(signals.snapshot().counters['webhook.alert_log_failed']).toBe(1);
    expect(signals.snapshot().counters['webhook.alert_log_written'] ?? 0).toBe(
      0,
    );
  });

  it('emits recovery and a later warning as distinct generations after restart', async () => {
    const stateStore = new InMemoryWhatsAppCapacityAlertStateStore();
    const sink = new InMemoryWhatsAppCapacityAlertSink();
    const first = coordinator(stateStore, sink);
    await first.observe({ ...base, state: 'WARNING', pendingPercent: 85 });
    await coordinator(stateStore, sink).observe({
      ...base,
      state: 'NORMAL',
      pendingPercent: 20,
    });
    await coordinator(stateStore, sink).observe({
      ...base,
      state: 'WARNING',
      pendingPercent: 85,
    });

    expect(sink.alerts.map((alert) => alert.state)).toEqual([
      'WARNING',
      'NORMAL',
      'WARNING',
    ]);
    expect(sink.alerts.map((alert) => alert.idempotencyKey)).toEqual([
      'whatsapp-capacity:tenant-synthetic:integration-synthetic:1:WARNING',
      'whatsapp-capacity:tenant-synthetic:integration-synthetic:2:NORMAL',
      'whatsapp-capacity:tenant-synthetic:integration-synthetic:3:WARNING',
    ]);
  });
});
