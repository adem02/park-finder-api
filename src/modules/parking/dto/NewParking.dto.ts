import { plainToInstance, Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  Matches,
  IsNumber,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  FREE_FIRST_MINUTES,
  FREE_WINDOWS_MAX,
  MAX_STAY_MINUTES,
  PARKING_KINDS,
  PARKING_PRICINGS,
  TIME_OF_DAY_PATTERN,
  WEEK_DAYS,
} from '../../../domain/constants/parking.constants';
import type {
  ParkingKind,
  ParkingPricing,
  WeekDay,
} from '../../../domain/types/parking.types';

class CoordinatesDTO {
  @ApiProperty({ example: 48.8566, minimum: -90, maximum: 90 })
  @IsNumber()
  @Type(() => Number)
  @Min(-90)
  @Max(90)
  latitude!: number;

  @ApiProperty({ example: 2.3522, minimum: -180, maximum: 180 })
  @IsNumber()
  @Type(() => Number)
  @Min(-180)
  @Max(180)
  longitude!: number;
}

/** Multipart sends strings: JSON for objects, "true"/"false" for booleans. */
const fromJson = ({ value }: { value: unknown }): unknown => {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value; // Not JSON: the array check below answers 400.
  }
};
const fromBoolean = ({ value }: { value: unknown }): unknown =>
  value === 'true' ? true : value === 'false' ? false : value;

export class FreeWindowDTO {
  @ApiProperty({ enum: WEEK_DAYS, isArray: true, example: ['mo', 'tu', 'we'] })
  @IsArray()
  @ArrayMinSize(1)
  @IsIn(WEEK_DAYS, { each: true })
  days!: WeekDay[];

  @ApiProperty({ example: '12:00', description: '24-hour clock, HH:MM' })
  @IsString()
  @Matches(TIME_OF_DAY_PATTERN)
  from!: string;

  @ApiProperty({
    example: '14:00',
    description: 'Before `from`: the window runs past midnight.',
  })
  @IsString()
  @Matches(TIME_OF_DAY_PATTERN)
  to!: string;
}

export class NewParkingInputDto {
  @ApiProperty({ example: 'Parking Centrale', minLength: 3, maxLength: 100 })
  @IsString()
  @MinLength(3)
  @MaxLength(100)
  name!: string;

  @ApiProperty({ example: 50, minimum: 1, maximum: 1000 })
  @IsInt()
  @Type(() => Number)
  @Min(1)
  @Max(1000)
  totalSpots!: number;

  @ApiPropertyOptional({
    enum: PARKING_KINDS,
    default: 'parking',
    description: 'A free car park, or free spaces along a street.',
  })
  @IsOptional()
  @IsIn(PARKING_KINDS)
  kind?: ParkingKind;

  @ApiPropertyOptional({ enum: PARKING_PRICINGS, default: 'free' })
  @IsOptional()
  @IsIn(PARKING_PRICINGS)
  pricing?: ParkingPricing;

  @ApiPropertyOptional({
    minimum: FREE_FIRST_MINUTES.min,
    maximum: FREE_FIRST_MINUTES.max,
    description: 'Partially free: the first minutes are free.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(FREE_FIRST_MINUTES.min)
  @Max(FREE_FIRST_MINUTES.max)
  freeFirstMinutes?: number;

  @ApiPropertyOptional({
    minimum: MAX_STAY_MINUTES.min,
    maximum: MAX_STAY_MINUTES.max,
    description: 'Partially free: free but limited to this stay.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(MAX_STAY_MINUTES.min)
  @Max(MAX_STAY_MINUTES.max)
  maxStayMinutes?: number;

  @ApiPropertyOptional({
    description: 'A parking disc is required (zone bleue).',
  })
  @IsOptional()
  @Transform(fromBoolean)
  @IsBoolean()
  discRequired?: boolean;

  @ApiPropertyOptional({
    type: [FreeWindowDTO],
    maxItems: FREE_WINDOWS_MAX,
    description: 'Partially free: free time windows (JSON in multipart).',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(FREE_WINDOWS_MAX)
  @ValidateNested({ each: true })
  @Transform(({ value }) => {
    const parsed = fromJson({ value });
    return Array.isArray(parsed)
      ? parsed.map((window) => plainToInstance(FreeWindowDTO, window as object))
      : parsed;
  })
  freeWindows?: FreeWindowDTO[];

  @ApiProperty({ type: CoordinatesDTO })
  @ValidateNested()
  @Transform(({ value }) =>
    plainToInstance(
      CoordinatesDTO,
      typeof value === 'string' ? (JSON.parse(value) as object) : value,
    ),
  )
  coordinates!: CoordinatesDTO;
}
