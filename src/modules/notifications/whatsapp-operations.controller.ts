import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Version,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { UserRole, WhatsAppPolicyType } from '@prisma/client';
import { CurrentSession } from '../../common/auth/current-user.decorator';
import type { AuthContext } from '../../common/auth/session.types';
import { Roles } from '../../common/auth/roles.decorator';
import {
  apiErrorEnvelopeResponses,
  apiSuccessEnvelopeResponse,
} from '../../common/openapi-envelope';
import {
  ApproveWhatsAppPolicyDto,
  ReconcileWhatsAppSpendActualDto,
  RevokeWhatsAppPolicyDto,
  RunWhatsAppWebhookReconciliationDto,
  UpdateWhatsAppDispatchControlDto,
} from './whatsapp-operations.dto';
import { WhatsAppOperationsService } from './whatsapp-operations.service';
import { WhatsAppPolicyService } from './whatsapp-policy.service';
import { WhatsAppWebhookReconciliationService } from './whatsapp-webhook-reconciliation.service';
import { PrismaWhatsAppSpendLedgerGuard } from './whatsapp-spending.guard';

@ApiTags('whatsapp-operations')
@ApiBearerAuth()
@Controller('notifications/whatsapp/operations')
@apiErrorEnvelopeResponses()
export class WhatsAppOperationsController {
  constructor(
    private readonly operations: WhatsAppOperationsService,
    private readonly policies: WhatsAppPolicyService,
    private readonly spending: PrismaWhatsAppSpendLedgerGuard,
    private readonly webhookReconciliation: WhatsAppWebhookReconciliationService,
  ) {}

  @Get()
  @Version('1')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: 'Read tenant-scoped WhatsApp operational readiness and telemetry',
    description:
      'Requires a current, tenant-scoped database policy approval and approver provenance. Reports only; never authorizes release or deletes evidence.',
  })
  @apiSuccessEnvelopeResponse({
    description: 'Tenant-scoped operational snapshot',
    status: 200,
    dataSchema: {
      type: 'object',
      required: [
        'globalDispatchEnabled',
        'releaseAuthorization',
        'integrations',
        'queues',
        'webhooks',
      ],
      properties: {
        globalDispatchEnabled: { type: 'boolean' },
        releaseAuthorization: {
          type: 'string',
          enum: ['NOT_GRANTED_BY_THIS_CHECK'],
        },
        integrations: { type: 'array', items: { type: 'object' } },
        queues: { type: 'object' },
        webhooks: { type: 'object' },
      },
    },
  })
  overview(@CurrentSession() context: AuthContext) {
    return this.operations.overview(context);
  }

  @Post('policies')
  @Version('1')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: 'Record a versioned WhatsApp operational policy approval',
    description:
      'Creates an immutable policy version and approval event only when the authenticated admin has a current database-backed approver grant for the exact policy scope. It cannot enable provider credentials or grant release authorization.',
  })
  @apiSuccessEnvelopeResponse({
    description: 'Recorded policy approval',
    status: 201,
    dataSchema: {
      type: 'object',
      required: ['policyId', 'version', 'status', 'revision', 'effectiveFrom'],
      properties: {
        policyId: { type: 'string', format: 'uuid' },
        version: { type: 'string' },
        status: { type: 'string', enum: ['APPROVED'] },
        revision: { type: 'integer', minimum: 1 },
        effectiveFrom: { type: 'string', format: 'date-time' },
        effectiveUntil: { type: 'string', format: 'date-time', nullable: true },
      },
    },
  })
  approvePolicy(
    @CurrentSession() context: AuthContext,
    @Body() input: ApproveWhatsAppPolicyDto,
  ) {
    return this.policies.approve(context, {
      policyType: input.policyType,
      scopeType: input.scopeType,
      version: input.version,
      policyDocument: input.policyDocument,
      sourceReference: input.sourceReference,
      reasonCode: input.reasonCode,
      expectedCurrentVersion: input.expectedCurrentVersion ?? null,
      effectiveUntil: input.effectiveUntil,
    });
  }

  @Get('policies/:policyType/history')
  @Version('1')
  @Roles(UserRole.ADMIN)
  @ApiParam({ name: 'policyType', enum: WhatsAppPolicyType })
  @ApiOperation({
    summary: 'Read tenant-scoped WhatsApp policy approval and audit history',
    description:
      'Reads immutable policy versions, approver grant provenance, effective state, and linked audit records in one repeatable-read database snapshot.',
  })
  @apiSuccessEnvelopeResponse({
    description: 'Tenant policy and approval history',
    status: 200,
    dataSchema: {
      type: 'object',
      required: ['policies'],
      properties: { policies: { type: 'array', items: { type: 'object' } } },
    },
  })
  policyHistory(
    @CurrentSession() context: AuthContext,
    @Param('policyType', new ParseEnumPipe(WhatsAppPolicyType))
    policyType: WhatsAppPolicyType,
  ) {
    return this.policies.history(context, policyType);
  }

  @Get('spend/:reservationId/history')
  @Version('1')
  @Roles(UserRole.ADMIN)
  @ApiParam({ name: 'reservationId', format: 'uuid' })
  @ApiOperation({
    summary:
      'Read tenant WhatsApp spend reservation and append-only ledger history',
    description:
      'Returns exact minor-unit ledger amounts and correlated actual-charge audit records in one repeatable-read snapshot; never deletes or changes financial evidence.',
  })
  @apiSuccessEnvelopeResponse({
    description: 'Tenant-scoped spend reservation history',
    status: 200,
    dataSchema: {
      type: 'object',
      required: ['reservation', 'events'],
      properties: {
        reservation: { type: 'object' },
        events: { type: 'array', items: { type: 'object' } },
      },
    },
  })
  spendHistory(
    @CurrentSession() context: AuthContext,
    @Param('reservationId', new ParseUUIDPipe()) reservationId: string,
  ) {
    return this.spending.reservationHistory(context, reservationId);
  }

  @Post('spend/:reservationId/reconcile')
  @Version('1')
  @Roles(UserRole.ADMIN)
  @ApiParam({ name: 'reservationId', format: 'uuid' })
  @ApiOperation({
    summary: 'Reconcile an actual WhatsApp charge to a tenant reservation',
    description:
      'Requires a current tenant-scoped spend-approver grant. Records an exact integer minor-unit amount, source reference, actor, and append-only ledger/audit events; actual charges are recorded even when they put the tenant over its hard limit.',
  })
  @apiSuccessEnvelopeResponse({
    description: 'Recorded actual-charge reconciliation',
    status: 201,
    dataSchema: {
      type: 'object',
      required: [
        'reservationId',
        'status',
        'revision',
        'changed',
        'hardLimitExceeded',
      ],
      properties: {
        reservationId: { type: 'string', format: 'uuid' },
        status: { type: 'string', enum: ['ACTUAL_RECONCILED'] },
        revision: { type: 'integer', minimum: 1 },
        changed: { type: 'boolean' },
        hardLimitExceeded: { type: 'boolean' },
      },
    },
  })
  reconcileActualSpend(
    @CurrentSession() context: AuthContext,
    @Param('reservationId', new ParseUUIDPipe()) reservationId: string,
    @Body() input: ReconcileWhatsAppSpendActualDto,
  ) {
    return this.spending.reconcileActual(context, reservationId, input);
  }

  @Post('policies/:policyId/revoke')
  @Version('1')
  @Roles(UserRole.ADMIN)
  @ApiParam({ name: 'policyId', format: 'uuid' })
  @ApiOperation({
    summary: 'Revoke an active WhatsApp operational policy',
    description:
      'Appends a revocation event under the exact scope and expected policy revision; stale revocations are rejected.',
  })
  @apiSuccessEnvelopeResponse({
    description: 'Recorded policy revocation',
    status: 201,
    dataSchema: {
      type: 'object',
      required: ['policyId', 'status', 'revision'],
      properties: {
        policyId: { type: 'string', format: 'uuid' },
        status: { type: 'string', enum: ['REVOKED'] },
        revision: { type: 'integer', minimum: 2 },
      },
    },
  })
  revokePolicy(
    @CurrentSession() context: AuthContext,
    @Param('policyId', new ParseUUIDPipe()) policyId: string,
    @Body() input: RevokeWhatsAppPolicyDto,
  ) {
    return this.policies.revoke(context, policyId, input);
  }

  @Patch('integrations/:integrationId/dispatch-control')
  @Version('1')
  @Roles(UserRole.ADMIN)
  @ApiParam({ name: 'integrationId', format: 'uuid' })
  @ApiOperation({
    summary: 'Set tenant-level WhatsApp dispatch control',
    description:
      'An idempotent setting change serialized against the integration row and recorded in append-only control and audit history. Global dispatch disablement remains authoritative.',
  })
  @apiSuccessEnvelopeResponse({
    description: 'Tenant dispatch-control state',
    status: 200,
    dataSchema: {
      type: 'object',
      required: [
        'changed',
        'enabled',
        'revision',
        'globalDispatchEnabled',
        'requestId',
      ],
      properties: {
        changed: { type: 'boolean' },
        enabled: { type: 'boolean' },
        revision: { type: 'integer', minimum: 0 },
        globalDispatchEnabled: { type: 'boolean' },
        requestId: { type: 'string', format: 'uuid' },
      },
    },
  })
  updateDispatchControl(
    @CurrentSession() context: AuthContext,
    @Param('integrationId', new ParseUUIDPipe()) integrationId: string,
    @Body() input: UpdateWhatsAppDispatchControlDto,
  ) {
    return this.operations.updateDispatchControl(context, integrationId, input);
  }

  @Post('integrations/:integrationId/webhook-reconciliation')
  @HttpCode(200)
  @Version('1')
  @Roles(UserRole.ADMIN)
  @ApiParam({ name: 'integrationId', format: 'uuid' })
  @ApiOperation({
    summary: 'Manually process one bounded WhatsApp webhook inbox batch',
    description:
      'Requires an active tenant admin with current tenant-scoped WhatsApp operations approval. Tenant scope comes from the authenticated session; the caller selects only PENDING or UNMATCHED and cannot override the configured batch size. No schedule or provider action is activated.',
  })
  @apiSuccessEnvelopeResponse({
    description: 'Bounded webhook reconciliation result',
    status: 200,
    dataSchema: {
      type: 'object',
      required: ['requestId', 'phase', 'processed', 'unresolved', 'conflicts'],
      properties: {
        requestId: { type: 'string', format: 'uuid' },
        phase: { type: 'string', enum: ['PENDING', 'UNMATCHED'] },
        processed: { type: 'integer', minimum: 0 },
        unresolved: { type: 'integer', minimum: 0 },
        conflicts: { type: 'integer', minimum: 0 },
      },
    },
  })
  runWebhookReconciliation(
    @CurrentSession() context: AuthContext,
    @Param('integrationId', new ParseUUIDPipe()) integrationId: string,
    @Body() input: RunWhatsAppWebhookReconciliationDto,
  ) {
    return this.webhookReconciliation.runManualBatch(
      context,
      integrationId,
      input.phase,
    );
  }

  @Get('integrations/:integrationId/dispatch-control/history')
  @Version('1')
  @Roles(UserRole.ADMIN)
  @ApiParam({ name: 'integrationId', format: 'uuid' })
  @ApiOperation({
    summary: 'Read tenant WhatsApp dispatch-control audit history',
  })
  @apiSuccessEnvelopeResponse({
    description: 'Recent append-only control events',
    status: 200,
    dataSchema: {
      type: 'object',
      required: ['events', 'auditTransitions'],
      properties: {
        events: { type: 'array', items: { type: 'object' } },
        auditTransitions: { type: 'array', items: { type: 'object' } },
      },
    },
  })
  controlHistory(
    @CurrentSession() context: AuthContext,
    @Param('integrationId', new ParseUUIDPipe()) integrationId: string,
  ) {
    return this.operations.controlHistory(context, integrationId);
  }
}
