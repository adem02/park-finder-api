import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { CONTENT_ITEM_REPORT_REASONS } from '../../../domain/constants/content-report.constants';
import { MODERATION_NOTE_MAX_LENGTH } from '../../../domain/constants/content-moderation.constants';
import { MODERATION_REASON_MAX_LENGTH } from '../../../domain/constants/moderation.constants';

export class HideContentInputDTO {
  @ApiProperty({
    enum: CONTENT_ITEM_REPORT_REASONS,
    description: 'Shown to the author, as with reports',
  })
  @IsIn(CONTENT_ITEM_REPORT_REASONS)
  reason!: string;

  @ApiProperty({
    required: false,
    maxLength: MODERATION_NOTE_MAX_LENGTH,
    description: 'Required with "other"',
  })
  @IsOptional()
  @IsString()
  @MaxLength(MODERATION_NOTE_MAX_LENGTH)
  note?: string;
}

export class RestoreContentInputDTO {
  @ApiProperty({ required: false, maxLength: MODERATION_REASON_MAX_LENGTH })
  @IsOptional()
  @IsString()
  @MaxLength(MODERATION_REASON_MAX_LENGTH)
  reason?: string;
}
