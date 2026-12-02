import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsISO8601, IsOptional, IsString } from 'class-validator';
import { CAPABILITIES } from '../../../domain/constants/role.constants';
import type { Capability } from '../../../domain/types/role.types';
import { TeamChangeInputDTO } from './TeamChange.dto';

export class CapabilityParamsDTO {
  @ApiProperty()
  @IsString()
  userId!: string;

  @ApiProperty({ enum: CAPABILITIES })
  @IsIn(CAPABILITIES)
  capability!: Capability;
}

export class GrantCapabilityInputDTO extends TeamChangeInputDTO {
  @ApiPropertyOptional({
    example: '2026-12-31T23:59:59.000Z',
    description: 'End date (ISO 8601), in the future. Leave it out for no end.',
  })
  @IsOptional()
  @IsISO8601({ strict: true })
  expiresAt?: string;
}
