import { Injectable } from '@nestjs/common';
import type {
  NotificationType as PrismaNotificationType,
  Prisma,
  WhatsAppTemplateStatus,
} from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import type { NotificationType } from '../common/notifications/notification-routing.policy';

const PRISMA_NOTIFICATION_TYPE: Record<
  NotificationType,
  PrismaNotificationType
> = {
  'earn-confirmed': 'EARN_CONFIRMED',
  'redemption-confirmed': 'REDEMPTION_CONFIRMED',
  'transaction-reversed': 'TRANSACTION_REVERSED',
  'balance-adjusted': 'BALANCE_ADJUSTED',
  'card-replaced': 'CARD_REPLACED',
  'credit-expiry-reminder-v1': 'CREDIT_EXPIRY_REMINDER_V1',
};

const POLICY_NOTIFICATION_TYPE: Record<
  PrismaNotificationType,
  NotificationType
> = {
  EARN_CONFIRMED: 'earn-confirmed',
  REDEMPTION_CONFIRMED: 'redemption-confirmed',
  TRANSACTION_REVERSED: 'transaction-reversed',
  BALANCE_ADJUSTED: 'balance-adjusted',
  CARD_REPLACED: 'card-replaced',
  CREDIT_EXPIRY_REMINDER_V1: 'credit-expiry-reminder-v1',
};

export type WhatsAppConfigurationLookup = Readonly<{
  tenantId: string;
  integrationId: string;
  notificationType: NotificationType;
}>;

export type WhatsAppTenantIntegrationConfiguration = Readonly<{
  id: string;
  tenantId: string;
  wabaId: string;
  phoneNumberId: string;
  enabled: boolean;
  accessTokenSecretReference: string | null;
}>;

export type WhatsAppTemplateBindingConfiguration = Readonly<{
  id: string;
  tenantId: string;
  integrationId: string;
  notificationType: NotificationType;
  templateId: string | null;
  templateName: string;
  language: string;
  category: string | null;
  version: number;
  status: WhatsAppTemplateStatus;
  enabled: boolean;
  approvedAt: Date | null;
  statusVerifiedAt: Date | null;
  parameterFormat: string | null;
  expectedParameters: Prisma.JsonValue | null;
  approvedContentHash: string | null;
}>;

export type WhatsAppTenantConfiguration = Readonly<{
  integration: WhatsAppTenantIntegrationConfiguration;
  dispatchControlEnabled: boolean;
  templateBindings: readonly WhatsAppTemplateBindingConfiguration[];
}>;

export interface WhatsAppTenantConfigurationResolver {
  resolve(
    lookup: WhatsAppConfigurationLookup,
  ): Promise<WhatsAppTenantConfiguration | null>;
}

/**
 * Loads configuration with tenant and integration predicates on every query.
 * This read-only resolver is not the P6 dispatch authorization transaction;
 * P6 must revalidate gates and evidence at its submission boundary.
 */
@Injectable()
export class PrismaWhatsAppTenantConfigurationResolver implements WhatsAppTenantConfigurationResolver {
  constructor(private readonly prisma: PrismaService) {}

  async resolve(
    lookup: WhatsAppConfigurationLookup,
  ): Promise<WhatsAppTenantConfiguration | null> {
    const integration = await this.prisma.whatsAppTenantIntegration.findFirst({
      where: { id: lookup.integrationId, tenantId: lookup.tenantId },
      select: {
        id: true,
        tenantId: true,
        wabaId: true,
        phoneNumberId: true,
        enabled: true,
        accessTokenSecretReference: true,
      },
    });
    if (!integration) return null;

    const [control, templateBindings] = await Promise.all([
      this.prisma.whatsAppDispatchControl.findFirst({
        where: {
          tenantId: lookup.tenantId,
          integrationId: lookup.integrationId,
        },
        select: { enabled: true },
      }),
      this.prisma.whatsAppTemplateBinding.findMany({
        where: {
          tenantId: lookup.tenantId,
          integrationId: lookup.integrationId,
          notificationType: PRISMA_NOTIFICATION_TYPE[lookup.notificationType],
        },
        select: {
          id: true,
          tenantId: true,
          integrationId: true,
          notificationType: true,
          templateId: true,
          templateName: true,
          language: true,
          category: true,
          version: true,
          status: true,
          enabled: true,
          approvedAt: true,
          statusVerifiedAt: true,
          parameterFormat: true,
          expectedParameters: true,
          approvedContentHash: true,
        },
        orderBy: { version: 'desc' },
      }),
    ]);

    return {
      integration,
      dispatchControlEnabled: control?.enabled === true,
      templateBindings: templateBindings.map((binding) => ({
        ...binding,
        notificationType: POLICY_NOTIFICATION_TYPE[binding.notificationType],
      })),
    };
  }
}
