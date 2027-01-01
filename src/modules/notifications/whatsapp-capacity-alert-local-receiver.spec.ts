import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  InMemoryWhatsAppCapacityAlertStateStore,
  WhatsAppCapacityAlertCoordinator,
} from './whatsapp-capacity-alerts';
import type {
  WhatsAppCapacityAlert,
  WhatsAppCapacityAlertSink,
} from './whatsapp-capacity-alerts';
import { WhatsAppOperationsSignals } from './whatsapp-operations.signals';

describe('WhatsApp capacity alert local receiver simulation', () => {
  it('delivers one redacted synthetic transition only to a loopback receiver', async () => {
    const received: WhatsAppCapacityAlert[] = [];
    const server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        received.push(
          JSON.parse(
            Buffer.concat(chunks).toString('utf8'),
          ) as WhatsAppCapacityAlert,
        );
        response.writeHead(202).end();
      });
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });

    try {
      const address = server.address() as AddressInfo;
      const url = `http://127.0.0.1:${address.port}/synthetic-alert`;
      const sink: WhatsAppCapacityAlertSink = {
        async publish(alert) {
          const response = await fetch(url, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(alert),
          });
          if (response.status !== 202) {
            throw new Error('Local synthetic alert receiver rejected delivery');
          }
        },
      };
      const coordinator = new WhatsAppCapacityAlertCoordinator(
        new InMemoryWhatsAppCapacityAlertStateStore(),
        sink,
        new WhatsAppOperationsSignals(),
      );

      await coordinator.observe({
        tenantId: 'tenant-synthetic',
        integrationId: 'integration-synthetic',
        policyVersion: 'capacity-synthetic-v1',
        state: 'WARNING',
        pendingCount: 85,
        retainedCount: 10,
        pendingLimit: 100,
        retainedLimit: 500,
        pendingPercent: 85,
        retainedPercent: 2,
      });

      expect(received).toHaveLength(1);
      expect(received[0]).toMatchObject({
        state: 'WARNING',
        pendingCount: 85,
        idempotencyKey: expect.stringContaining(':1:WARNING') as never,
      });
      expect(JSON.stringify(received)).not.toMatch(
        /phone|customer|payload|providerMessageId/i,
      );
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });
});
