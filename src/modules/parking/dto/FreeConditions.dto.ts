import { ApiProperty } from '@nestjs/swagger';
import { WEEK_DAYS } from '../../../domain/constants/parking.constants';
import type { WeekDay } from '../../../domain/types/parking.types';
import type { FreeConditionsVO } from '../../../domain/value-objects/FreeConditions.vo';

export class FreeWindowResponseDto {
  @ApiProperty({ enum: WEEK_DAYS, isArray: true, example: ['mo', 'tu'] })
  days!: WeekDay[];

  @ApiProperty({ example: '12:00' })
  from!: string;

  @ApiProperty({ example: '14:00' })
  to!: string;
}

/** The conditions of a partially free spot; all empty when it is totally free. */
export class FreeConditionsResponseDto {
  @ApiProperty({ nullable: true, example: 30, type: Number })
  freeFirstMinutes!: number | null;

  @ApiProperty({ nullable: true, example: 120, type: Number })
  maxStayMinutes!: number | null;

  @ApiProperty({ example: false })
  discRequired!: boolean;

  @ApiProperty({ type: [FreeWindowResponseDto] })
  freeWindows!: FreeWindowResponseDto[];

  static from(conditions: FreeConditionsVO): FreeConditionsResponseDto {
    return {
      freeFirstMinutes: conditions.freeFirstMinutes,
      maxStayMinutes: conditions.maxStayMinutes,
      discRequired: conditions.discRequired,
      freeWindows: conditions.freeWindows.map((window) => ({
        days: [...window.days],
        from: window.from,
        to: window.to,
      })),
    };
  }
}
