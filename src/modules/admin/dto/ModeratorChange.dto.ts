import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { MODERATION_REASON_MAX_LENGTH } from '../../../domain/constants/moderation.constants';

export class ModeratorChangeInputDTO {
  @ApiPropertyOptional({
    example: 'Active local contributor, knows Reims well',
    maxLength: MODERATION_REASON_MAX_LENGTH,
    description: 'Written to the audit log.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(MODERATION_REASON_MAX_LENGTH)
  reason?: string;
}
