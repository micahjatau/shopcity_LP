import { Body, Controller, HttpCode, Post, Version } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { CurrentSession } from '../../common/auth/current-user.decorator';
import type { AuthContext } from '../../common/auth/session.types';
import { Roles } from '../../common/auth/roles.decorator';
import {
  apiErrorEnvelopeResponses,
  apiSuccessEnvelopeResponse,
} from '../../common/openapi-envelope';
import { PlaceWhatsAppEvidenceHoldDto } from './whatsapp-evidence.dto';
import { WhatsAppEvidenceLifecycleService } from './whatsapp-evidence-lifecycle.service';

@ApiTags('whatsapp-evidence')
@ApiBearerAuth()
@Controller('notifications/whatsapp/evidence')
@apiErrorEnvelopeResponses()
export class WhatsAppEvidenceController {
  constructor(private readonly evidence: WhatsAppEvidenceLifecycleService) {}

  @Post('export')
  @Version('1')
  @HttpCode(200)
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: 'Export a bounded, redacted WhatsApp evidence report',
    description:
      'Requires an active same-tenant admin operator and a separate effective EVIDENCE_EXPORT policy. Returns at most 100 normalized webhook-inbox records; raw payloads and identifiers are omitted. The export is audited.',
  })
  @apiSuccessEnvelopeResponse({
    description: 'Bounded redacted evidence export',
    status: 200,
    dataSchema: {
      type: 'object',
      required: [
        'requestId',
        'generatedAt',
        'exportPolicyVersion',
        'recordCount',
        'totalAvailableCount',
        'truncated',
        'records',
      ],
      properties: {
        requestId: { type: 'string', format: 'uuid' },
        generatedAt: { type: 'string', format: 'date-time' },
        exportPolicyVersion: { type: 'string' },
        recordCount: { type: 'integer', minimum: 0, maximum: 100 },
        totalAvailableCount: { type: 'integer', minimum: 0 },
        truncated: { type: 'boolean' },
        records: {
          type: 'array',
          maxItems: 100,
          items: {
            type: 'object',
            required: [
              'recordReference',
              'normalizedStatus',
              'receivedAt',
              'authenticated',
              'processingState',
            ],
            properties: {
              recordReference: { type: 'string' },
              normalizedStatus: { type: 'string' },
              providerEventAt: {
                type: 'string',
                format: 'date-time',
                nullable: true,
              },
              receivedAt: { type: 'string', format: 'date-time' },
              authenticated: { type: 'boolean' },
              processingState: { type: 'string' },
              processedAt: {
                type: 'string',
                format: 'date-time',
                nullable: true,
              },
              safeProcessingErrorCategory: { type: 'string', nullable: true },
            },
          },
        },
      },
    },
  })
  exportEvidence(@CurrentSession() context: AuthContext) {
    return this.evidence.exportEvidence(context);
  }

  @Post('retention/dry-run')
  @Version('1')
  @HttpCode(200)
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: 'Run a non-destructive WhatsApp evidence retention assessment',
    description:
      'Requires an active same-tenant admin operator and an effective persisted RETENTION policy. Uses trusted database time, excludes active legal holds, appends an audit record, and never deletes or changes source evidence.',
  })
  @apiSuccessEnvelopeResponse({
    description: 'Non-destructive retention assessment',
    status: 200,
    dataSchema: {
      type: 'object',
      required: ['requestId', 'generatedAt', 'status', 'deletionExecuted'],
      properties: {
        requestId: { type: 'string', format: 'uuid' },
        generatedAt: { type: 'string', format: 'date-time' },
        status: {
          type: 'string',
          enum: [
            'READY',
            'BLOCKED_NO_EFFECTIVE_POLICY',
            'BLOCKED_INVALID_POLICY',
          ],
        },
        retentionPolicyVersion: { type: 'string', nullable: true },
        minimumAgeMs: { type: 'integer', minimum: 1, nullable: true },
        cutoffAt: { type: 'string', format: 'date-time', nullable: true },
        ageEligibleCount: { type: 'integer', minimum: 0, nullable: true },
        heldCount: { type: 'integer', minimum: 0, nullable: true },
        eligibleCount: { type: 'integer', minimum: 0, nullable: true },
        deletionExecuted: { type: 'boolean', enum: [false] },
      },
    },
  })
  retentionDryRun(@CurrentSession() context: AuthContext) {
    return this.evidence.runRetentionDryRun(context);
  }

  @Post('holds')
  @Version('1')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: 'Place an immutable legal hold on same-tenant webhook evidence',
    description:
      'Requires an active same-tenant admin operator. Accepts only an opaque bounded source reference. Holds are append-only and this API has no update, release, or delete operation.',
  })
  @apiSuccessEnvelopeResponse({
    description: 'Active legal hold record',
    status: 201,
    dataSchema: {
      type: 'object',
      required: [
        'holdId',
        'recordReference',
        'status',
        'placedAt',
        'requestId',
        'created',
      ],
      properties: {
        holdId: { type: 'string', format: 'uuid' },
        recordReference: { type: 'string' },
        status: { type: 'string', enum: ['ACTIVE'] },
        placedAt: { type: 'string', format: 'date-time' },
        requestId: { type: 'string', format: 'uuid' },
        created: { type: 'boolean' },
      },
    },
  })
  placeLegalHold(
    @CurrentSession() context: AuthContext,
    @Body() input: PlaceWhatsAppEvidenceHoldDto,
  ) {
    return this.evidence.placeLegalHold(context, input);
  }
}
