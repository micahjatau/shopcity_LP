import { randomUUID } from 'node:crypto';
import type {
  WhatsAppProvider,
  WhatsAppProviderDependencies,
  WhatsAppProviderOutcome,
  WhatsAppProviderRuntimeConfiguration,
} from './whatsapp.provider';
import { WhatsAppCloudApiProvider } from './whatsapp.provider';

export const WHATSAPP_PROVIDER = Symbol('WHATSAPP_PROVIDER');

/**
 * The disabled branch does not instantiate the Cloud API provider and cannot
 * resolve credentials, read tenant configuration, or make a network request.
 */
export function createWhatsAppProvider(
  runtime: WhatsAppProviderRuntimeConfiguration,
  dependencies: WhatsAppProviderDependencies,
): WhatsAppProvider {
  if (runtime.enabled !== true) return new DisabledWhatsAppProvider();
  return new WhatsAppCloudApiProvider(runtime, dependencies);
}

class DisabledWhatsAppProvider implements WhatsAppProvider {
  sendTemplate(): Promise<WhatsAppProviderOutcome> {
    return Promise.resolve({
      kind: 'confirmed-non-submission',
      proof: 'LOCAL_PRE_SEND',
      proofReference: randomUUID(),
      safeFailureCategory: 'whatsapp.disabled',
    });
  }
}
