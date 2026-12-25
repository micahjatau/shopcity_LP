import { randomUUID } from 'node:crypto';
import { PrismaService } from '../src/database/prisma.service';
import { PrismaWhatsAppTenantConfigurationResolver } from '../src/jobs/whatsapp.configuration';

const p9DatabaseUrl = process.env.SHOPCITY_P9_P5_DATABASE_URL;
const legacyDatabaseUrl = process.env.P5_DATABASE_URL;
const databaseUrl = p9DatabaseUrl ?? legacyDatabaseUrl;
const isP9Target = p9DatabaseUrl !== undefined;
if (
  process.env.P5_REQUIRE_DATABASE === 'true' &&
  !p9DatabaseUrl &&
  !legacyDatabaseUrl
) {
  throw new Error(
    'P5_REQUIRE_DATABASE=true requires an isolated P5 database URL',
  );
}
const describeP5 = databaseUrl ? describe : describe.skip;

describeP5(
  'P5 WhatsApp tenant configuration (task-owned PostgreSQL only)',
  () => {
    let prisma: PrismaService;
    let resolver: PrismaWhatsAppTenantConfigurationResolver;

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('P5_DATABASE_URL is required');
      if (process.env.DATABASE_URL !== databaseUrl) {
        throw new Error('DATABASE_URL must equal the explicit isolated P5 URL');
      }
      const parsed = new URL(databaseUrl);
      const queryParameters = [...parsed.searchParams.keys()];
      const isAuthorizedP9Target =
        isP9Target &&
        p9DatabaseUrl === databaseUrl &&
        parsed.protocol === 'postgresql:' &&
        parsed.hostname === '172.28.254.2' &&
        parsed.port === '5432' &&
        parsed.pathname === '/shopcity_p9_integrated' &&
        parsed.username === 'p9p6b' &&
        parsed.password.length > 0 &&
        queryParameters.length === 1 &&
        queryParameters[0] === 'schema' &&
        parsed.searchParams.get('schema') === 'public';
      const isLegacyTarget =
        !isP9Target &&
        parsed.hostname === '172.30.254.2' &&
        parsed.port === '5432' &&
        parsed.pathname === '/shopcity_p5';
      if (!isAuthorizedP9Target && !isLegacyTarget) {
        throw new Error(
          'P5 integration tests require the exact task-owned database',
        );
      }
      prisma = new PrismaService();
      await prisma.$connect();
      const identity = await prisma.$queryRaw<
        Array<{
          databaseName: string;
          serverAddress: string;
          databaseUser: string;
          isStandby: boolean;
        }>
      >`SELECT current_database() AS "databaseName",
          host(inet_server_addr()) AS "serverAddress",
          current_user AS "databaseUser",
          pg_is_in_recovery() AS "isStandby"`;
      const identityMatches = isAuthorizedP9Target
        ? identity[0]?.databaseName === 'shopcity_p9_integrated' &&
          identity[0]?.serverAddress === '172.28.254.2' &&
          identity[0]?.databaseUser === 'p9p6b' &&
          identity[0]?.isStandby === false
        : identity[0]?.databaseName === 'shopcity_p5' &&
          identity[0]?.serverAddress === '172.30.254.2';
      if (!identityMatches) {
        await prisma.$disconnect();
        throw new Error(
          `P5 integration test refused database identity (${identity[0]?.databaseName ?? 'missing'} at ${identity[0]?.serverAddress ?? 'unknown'})`,
        );
      }
      resolver = new PrismaWhatsAppTenantConfigurationResolver(prisma);
    });

    afterAll(async () => {
      if (prisma) await prisma.$disconnect();
    });

    it('resolves only the tenant-scoped integration and preserves disabled defaults', async () => {
      const tenantId = randomUUID();
      const otherTenantId = randomUUID();
      let integrationId: string | null = null;

      try {
        await prisma.tenant.createMany({
          data: [
            { id: tenantId, name: 'Synthetic P5 Tenant A' },
            { id: otherTenantId, name: 'Synthetic P5 Tenant B' },
          ],
        });
        const integration = await prisma.whatsAppTenantIntegration.create({
          data: {
            tenantId,
            wabaId: `9${randomUUID().replace(/-/g, '').slice(0, 14)}`,
            phoneNumberId: `8${randomUUID().replace(/-/g, '').slice(0, 14)}`,
            accessTokenSecretReference: 'test-only/secret-reference',
          },
        });
        integrationId = integration.id;
        const control = await prisma.whatsAppDispatchControl.create({
          data: { tenantId, integrationId },
        });
        const binding = await prisma.whatsAppTemplateBinding.create({
          data: {
            tenantId,
            integrationId,
            notificationType: 'EARN_CONFIRMED',
            templateName: 'shopcity_earn_confirmed_v1',
            language: 'en_US',
            version: 1,
          },
        });

        const result = await resolver.resolve({
          tenantId,
          integrationId,
          notificationType: 'earn-confirmed',
        });
        expect(result).toMatchObject({
          integration: {
            id: integrationId,
            tenantId,
            enabled: false,
            accessTokenSecretReference: 'test-only/secret-reference',
          },
          dispatchControlEnabled: false,
          templateBindings: [
            {
              id: binding.id,
              tenantId,
              integrationId,
              notificationType: 'earn-confirmed',
              templateId: null,
              enabled: false,
              status: 'UNKNOWN',
              statusVerifiedAt: null,
              parameterFormat: null,
              expectedParameters: null,
              approvedContentHash: null,
            },
          ],
        });
        expect(control.enabled).toBe(false);

        await expect(
          resolver.resolve({
            tenantId: otherTenantId,
            integrationId,
            notificationType: 'earn-confirmed',
          }),
        ).resolves.toBeNull();
      } finally {
        if (integrationId) {
          await prisma.whatsAppTemplateBinding.deleteMany({
            where: { tenantId, integrationId },
          });
          await prisma.whatsAppDispatchControl.deleteMany({
            where: { tenantId, integrationId },
          });
          await prisma.whatsAppTenantIntegration.deleteMany({
            where: { tenantId, id: integrationId },
          });
        }
        await prisma.tenant.deleteMany({
          where: { id: { in: [tenantId, otherTenantId] } },
        });
      }
    });
  },
);
