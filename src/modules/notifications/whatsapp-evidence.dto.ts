import { ApiProperty } from '@nestjs/swagger';
import { IsString, IsUUID, Matches } from 'class-validator';

const SAFE_SOURCE_REFERENCE = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/;

export class PlaceWhatsAppEvidenceHoldDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  webhookInboxId!: string;

  @ApiProperty({
    description:
      'Opaque external reference only. Do not include legal text or personal data.',
    pattern: '^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$',
  })
  @IsString()
  @Matches(SAFE_SOURCE_REFERENCE)
  sourceReference!: string;
}
