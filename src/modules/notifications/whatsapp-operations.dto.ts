import { ApiProperty } from '@nestjs/swagger';
import { WhatsAppPolicyScopeType, WhatsAppPolicyType } from '@prisma/client';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Min,
} from 'class-validator';
import type { WhatsAppWebhookReconciliationPhase } from './whatsapp-webhook-reconciliation.service';

export const WHATSAPP_CONTROL_REASON_CODES = [
  'EMERGENCY_ACTION',
  'CAPACITY_CONTAINMENT',
  'CREDENTIAL_CONCERN',
  'TEMPLATE_CONCERN',
  'POLICY_PAUSE',
  'OTHER',
] as const;

export class ApproveWhatsAppPolicyDto {
  @ApiProperty({ enum: WhatsAppPolicyType })
  @IsEnum(WhatsAppPolicyType)
  policyType!: WhatsAppPolicyType;

  @ApiProperty({ enum: WhatsAppPolicyScopeType })
  @IsEnum(WhatsAppPolicyScopeType)
  scopeType!: WhatsAppPolicyScopeType;

  @ApiProperty({ pattern: '^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$' })
  @IsString()
  @Matches(/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/)
  version!: string;

  @ApiProperty({ type: 'object', additionalProperties: true })
  @IsObject()
  policyDocument!: Record<string, unknown>;

  @ApiProperty({ pattern: '^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$' })
  @IsString()
  @Matches(/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/)
  sourceReference!: string;

  @ApiProperty({ pattern: '^[A-Z][A-Z0-9_]{2,63}$' })
  @IsString()
  @Matches(/^[A-Z][A-Z0-9_]{2,63}$/)
  reasonCode!: string;

  @ApiProperty({
    nullable: true,
    description: 'Expected active policy version, or null when none is active.',
  })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/)
  expectedCurrentVersion?: string | null;

  @ApiProperty({ required: false, format: 'date-time' })
  @IsOptional()
  @IsDateString()
  effectiveUntil?: string;
}

export class ReconcileWhatsAppSpendActualDto {
  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  expectedRevision!: number;

  @ApiProperty({ pattern: '^(0|[1-9][0-9]{0,17})$' })
  @IsString()
  @Matches(/^(0|[1-9][0-9]{0,17})$/)
  actualChargeMinorUnits!: string;

  @ApiProperty({ pattern: '^[A-Z]{3}$' })
  @IsString()
  @Matches(/^[A-Z]{3}$/)
  currency!: string;

  @ApiProperty({ pattern: '^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$' })
  @IsString()
  @Matches(/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/)
  sourceEventReference!: string;

  @ApiProperty({ pattern: '^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$' })
  @IsString()
  @Matches(/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/)
  sourceVersion!: string;

  @ApiProperty({ pattern: '^[A-Z][A-Z0-9_]{2,63}$' })
  @IsString()
  @Matches(/^[A-Z][A-Z0-9_]{2,63}$/)
  reasonCode!: string;
}

export class RevokeWhatsAppPolicyDto {
  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  expectedRevision!: number;

  @ApiProperty({ pattern: '^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$' })
  @IsString()
  @Matches(/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/)
  sourceReference!: string;

  @ApiProperty({ pattern: '^[A-Z][A-Z0-9_]{2,63}$' })
  @IsString()
  @Matches(/^[A-Z][A-Z0-9_]{2,63}$/)
  reasonCode!: string;
}

export class UpdateWhatsAppDispatchControlDto {
  @ApiProperty({
    description:
      'Tenant integration dispatch setting; global gate remains authoritative.',
  })
  @IsBoolean()
  enabled!: boolean;

  @ApiProperty({
    minimum: 0,
    description:
      'Current append-only control-event revision from the overview response.',
  })
  @IsInt()
  @Min(0)
  expectedRevision!: number;

  @ApiProperty({ enum: WHATSAPP_CONTROL_REASON_CODES })
  @IsString()
  @IsIn(WHATSAPP_CONTROL_REASON_CODES)
  reasonCode!: (typeof WHATSAPP_CONTROL_REASON_CODES)[number];
}

export const WHATSAPP_WEBHOOK_RECONCILIATION_PHASES = [
  'PENDING',
  'UNMATCHED',
] as const;

export class RunWhatsAppWebhookReconciliationDto {
  @ApiProperty({
    enum: WHATSAPP_WEBHOOK_RECONCILIATION_PHASES,
    description:
      'Select exactly one configured-size webhook inbox batch to process.',
  })
  @IsString()
  @IsIn(WHATSAPP_WEBHOOK_RECONCILIATION_PHASES)
  phase!: WhatsAppWebhookReconciliationPhase;
}
