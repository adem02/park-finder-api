import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { DISMISS_MAX_REPORTS } from '../../../domain/constants/content-report.constants';
import { MODERATION_REASON_MAX_LENGTH } from '../../../domain/constants/moderation.constants';

export class DismissReportsInputDTO {
  @ApiProperty({
    type: [String],
    description:
      'The reports seen on one content: only those still pending are dismissed',
  })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(DISMISS_MAX_REPORTS)
  @ArrayUnique()
  @IsString({ each: true })
  reportIds!: string[];

  @ApiProperty({ required: false, maxLength: MODERATION_REASON_MAX_LENGTH })
  @IsOptional()
  @IsString()
  @MaxLength(MODERATION_REASON_MAX_LENGTH)
  reason?: string;
}
