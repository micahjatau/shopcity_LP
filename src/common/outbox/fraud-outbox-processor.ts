export interface FraudOutboxProcessor {
  processOutboxEvent(tenantId: string, eventId: string): Promise<number>;
}
