import { PrismaWhatsAppTenantConfigurationResolver } from './whatsapp.configuration';
import type { PrismaService } from '../database/prisma.service';

const tenantId = '10000000-0000-4000-8000-000000000001';
const integrationId = '20000000-0000-4000-8000-000000000002';

function prismaMock() {
  const whatsAppTenantIntegration = { findFirst: jest.fn() };
  const whatsAppDispatchControl = { findFirst: jest.fn() };
  const whatsAppTemplateBinding = { findMany: jest.fn() };
  return {
    service: {
      whatsAppTenantIntegration,
      whatsAppDispatchControl,
      whatsAppTemplateBinding,
    } as unknown as PrismaService,
    whatsAppTenantIntegration,
    whatsAppDispatchControl,
    whatsAppTemplateBinding,
  };
}

describe('PrismaWhatsAppTenantConfigurationResolver', () => {
  it('scopes integration, dispatch control, and template reads by tenant and integration', async () => {
    const mocks = prismaMock();
    mocks.whatsAppTenantIntegration.findFirst.mockResolvedValue({
      id: integrationId,
      tenantId,
      wabaId: '100000000000001',
      phoneNumberId: '100000000000002',
      enabled: false,
      accessTokenSecretReference: 'test-secret-reference',
    });
    mocks.whatsAppDispatchControl.findFirst.mockResolvedValue({
      enabled: false,
    });
    mocks.whatsAppTemplateBinding.findMany.mockResolvedValue([]);
    const resolver = new PrismaWhatsAppTenantConfigurationResolver(
      mocks.service,
    );

    const result = await resolver.resolve({
      tenantId,
      integrationId,
      notificationType: 'earn-confirmed',
    });

    expect(mocks.whatsAppTenantIntegration.findFirst).toHaveBeenCalledWith({
      where: { id: integrationId, tenantId },
      select: {
        id: true,
        tenantId: true,
        wabaId: true,
        phoneNumberId: true,
        enabled: true,
        accessTokenSecretReference: true,
      },
    });
    expect(mocks.whatsAppDispatchControl.findFirst).toHaveBeenCalledWith({
      where: { tenantId, integrationId },
      select: { enabled: true },
    });
    expect(mocks.whatsAppTemplateBinding.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenantId, integrationId, notificationType: 'EARN_CONFIRMED' },
      }),
    );
    expect(result).toMatchObject({
      integration: { id: integrationId, tenantId, enabled: false },
      dispatchControlEnabled: false,
      templateBindings: [],
    });
  });

  it('maps persisted Prisma notification enums to the channel-neutral registry keys', async () => {
    const mocks = prismaMock();
    mocks.whatsAppTenantIntegration.findFirst.mockResolvedValue({
      id: integrationId,
      tenantId,
      wabaId: '100000000000001',
      phoneNumberId: '100000000000002',
      enabled: false,
      accessTokenSecretReference: null,
    });
    mocks.whatsAppDispatchControl.findFirst.mockResolvedValue(null);
    mocks.whatsAppTemplateBinding.findMany.mockResolvedValue([
      {
        id: '30000000-0000-4000-8000-000000000003',
        tenantId,
        integrationId,
        notificationType: 'EARN_CONFIRMED',
        templateId: null,
        templateName: 'shopcity_earn_confirmed_v1',
        language: 'en_US',
        category: null,
        version: 1,
        status: 'UNKNOWN',
        enabled: false,
        approvedAt: null,
        statusVerifiedAt: null,
        parameterFormat: null,
        expectedParameters: null,
        approvedContentHash: null,
      },
    ]);
    const resolver = new PrismaWhatsAppTenantConfigurationResolver(
      mocks.service,
    );

    const result = await resolver.resolve({
      tenantId,
      integrationId,
      notificationType: 'earn-confirmed',
    });

    expect(result?.templateBindings[0].notificationType).toBe('earn-confirmed');
    expect(result?.templateBindings[0].status).toBe('UNKNOWN');
    expect(result?.templateBindings[0].enabled).toBe(false);
  });

  it('does not continue to control or template reads when tenant-scoped integration is missing', async () => {
    const mocks = prismaMock();
    mocks.whatsAppTenantIntegration.findFirst.mockResolvedValue(null);
    const resolver = new PrismaWhatsAppTenantConfigurationResolver(
      mocks.service,
    );

    await expect(
      resolver.resolve({
        tenantId,
        integrationId,
        notificationType: 'earn-confirmed',
      }),
    ).resolves.toBeNull();
    expect(mocks.whatsAppDispatchControl.findFirst).not.toHaveBeenCalled();
    expect(mocks.whatsAppTemplateBinding.findMany).not.toHaveBeenCalled();
  });
});
