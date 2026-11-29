import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import {
  CONTENT_ITEM_REPORT_REASONS,
  PARKING_REPORT_REASONS,
  REPORT_DETAILS_MAX_LENGTH,
} from '../../../domain/constants/content-report.constants';
import type {
  ContentItemReportReason,
  ParkingReportReason,
} from '../../../domain/types/content-report.types';

const DETAILS = {
  description: 'Optional, required for "other".',
  maxLength: REPORT_DETAILS_MAX_LENGTH,
};

export class ParkingProblemReportInputDTO {
  @ApiProperty({ enum: PARKING_REPORT_REASONS, example: 'paying' })
  @IsIn(PARKING_REPORT_REASONS)
  reason!: ParkingReportReason;

  @ApiPropertyOptional({ ...DETAILS, example: 'Horodateur installé en mars' })
  @IsOptional()
  @IsString()
  @MaxLength(REPORT_DETAILS_MAX_LENGTH)
  details?: string;
}

/** A comment or a photo: the same reasons for both. */
export class ContentItemProblemReportInputDTO {
  @ApiProperty({ enum: CONTENT_ITEM_REPORT_REASONS, example: 'inappropriate' })
  @IsIn(CONTENT_ITEM_REPORT_REASONS)
  reason!: ContentItemReportReason;

  @ApiPropertyOptional(DETAILS)
  @IsOptional()
  @IsString()
  @MaxLength(REPORT_DETAILS_MAX_LENGTH)
  details?: string;
}
