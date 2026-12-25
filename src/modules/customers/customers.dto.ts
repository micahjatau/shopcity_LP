import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDefined,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import { CUSTOMER_REGISTRATION_NOTIFICATION_TYPES } from './customer-registration-notification-capture';

export class CustomerRegistrationNotificationIntentDto {
  @ApiProperty({ enum: ['SMS', 'WHATSAPP', 'EMAIL', 'NOT_SELECTED'] })
  @IsIn(['SMS', 'WHATSAPP', 'EMAIL', 'NOT_SELECTED'])
  choice!: 'SMS' | 'WHATSAPP' | 'EMAIL' | 'NOT_SELECTED';

  @ApiPropertyOptional({
    description:
      'Intent only; server-side verified customer evidence remains required.',
  })
  @IsOptional()
  @IsBoolean()
  whatsappConsent?: boolean;

  @ApiPropertyOptional({
    type: [String],
    enum: CUSTOMER_REGISTRATION_NOTIFICATION_TYPES,
    description:
      'Notification types for which separate SMS fallback authorization is requested.',
  })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn([...CUSTOMER_REGISTRATION_NOTIFICATION_TYPES], { each: true })
  smsFallbackNotificationTypes?: string[];
}

export class CreateCustomerDto {
  @ApiProperty()
  @IsString()
  fullName!: string;

  @ApiProperty()
  @IsString()
  phone!: string;

  @ApiProperty({ description: 'Unused barcode for the initial customer card' })
  @IsString()
  cardSerialNumber!: string;

  @ApiProperty({
    description: 'Affirmative acceptance of required loyalty-service terms',
  })
  @IsDefined()
  @IsBoolean()
  loyaltyConsent!: boolean;

  @ApiProperty({ description: 'Optional consent to marketing messages' })
  @IsDefined()
  @IsBoolean()
  marketingOptIn!: boolean;

  @ApiPropertyOptional({
    type: CustomerRegistrationNotificationIntentDto,
    description:
      'Optional transactional notification intent; contains no authorization evidence or staff/tenant identity.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => CustomerRegistrationNotificationIntentDto)
  notificationRegistration?: CustomerRegistrationNotificationIntentDto;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isStaff?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsString()
  branchId?: string;
}

export class UpdateCustomerDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  fullName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  phone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isStaff?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail()
  email?: string;
}

export class WithdrawWhatsAppConsentDto {
  @ApiProperty({
    format: 'uuid',
    description:
      'Current consent event pointer used to reject stale withdrawal attempts.',
  })
  @IsUUID()
  expectedCurrentEventId!: string;
}

export class CustomerNotificationPreferenceChoiceDto {
  @ApiProperty({ enum: ['SMS', 'WHATSAPP', 'EMAIL', 'NONE'] })
  @IsIn(['SMS', 'WHATSAPP', 'EMAIL', 'NONE'])
  choice!: 'SMS' | 'WHATSAPP' | 'EMAIL' | 'NONE';
}

export class UpdateCustomerNotificationPreferenceDto extends CustomerNotificationPreferenceChoiceDto {
  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description:
      'Current preference-event pointer, or null when no preference has been recorded.',
  })
  @IsOptional()
  @IsUUID()
  expectedCurrentEventId!: string | null;
}

export class ReenrollWhatsAppConsentDto {
  @ApiProperty({
    format: 'uuid',
    description:
      'Current consent event pointer required to reject stale re-enrollment.',
  })
  @IsUUID()
  expectedCurrentEventId!: string;
}

export class WithdrawCustomerMarketingPreferenceDto {
  @ApiProperty({
    description:
      'Authenticated store staff confirms the customer requested this change in person',
  })
  @IsDefined()
  @IsBoolean()
  confirmedInPersonRequest!: boolean;
}

export class UpdateCustomerStatusDto {
  @ApiProperty({ enum: ['ACTIVE', 'BLOCKED'] })
  @IsIn(['ACTIVE', 'BLOCKED'])
  status!: 'ACTIVE' | 'BLOCKED';
}
