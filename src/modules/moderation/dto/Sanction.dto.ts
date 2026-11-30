import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { MODERATION_REASON_MAX_LENGTH } from '../../../domain/constants/moderation.constants';
import {
  MUTE_DURATION_HOURS,
  SANCTION_REASON_MAX_LENGTH,
} from '../../../domain/constants/sanction.constants';
import type { SanctionHistoryItem } from '../../../application/gateway';
import type { MuteDuration } from '../../../domain/types/sanction.types';

const MUTE_DURATIONS = Object.keys(MUTE_DURATION_HOURS) as MuteDuration[];

export class WarnInputDTO {
  @ApiProperty({
    maxLength: SANCTION_REASON_MAX_LENGTH,
    description: 'Shown to the person',
  })
  @IsString()
  @MaxLength(SANCTION_REASON_MAX_LENGTH)
  reason!: string;
}

export class MuteInputDTO extends WarnInputDTO {
  @ApiProperty({
    enum: MUTE_DURATIONS,
    description:
      'Capped by rank: moderator 7d, admin 30d, super-admin no limit',
  })
  @IsIn(MUTE_DURATIONS)
  duration!: MuteDuration;
}

export class LiftSanctionInputDTO {
  @ApiProperty({
    required: false,
    maxLength: MODERATION_REASON_MAX_LENGTH,
    example: 'recours accepté',
  })
  @IsOptional()
  @IsString()
  @MaxLength(MODERATION_REASON_MAX_LENGTH)
  reason?: string;
}

export class IssuedSanctionOutputDTO {
  @ApiProperty({ description: 'Reference of the sanction' })
  readonly id: string;

  constructor(id: string) {
    this.id = id;
  }
}

export class SanctionHistoryItemDTO {
  @ApiProperty() readonly id: string;
  @ApiProperty({ enum: ['warning', 'mute'] }) readonly type: string;
  @ApiProperty() readonly reason: string;
  @ApiProperty() readonly startsAt: Date;
  @ApiProperty({ type: Date, nullable: true }) readonly endsAt: Date | null;
  @ApiProperty({ description: 'Not lifted, not expired' })
  readonly inForce: boolean;
  @ApiProperty() readonly issuedBy: {
    id: string;
    username: string | null;
    role: string;
  };
  @ApiProperty({ nullable: true }) readonly lifted: {
    at: Date;
    by: { id: string | null; username: string | null };
    reason: string | null;
  } | null;

  constructor(
    { sanction, issuerUsername, lifterUsername }: SanctionHistoryItem,
    now: Date,
  ) {
    this.id = sanction.id;
    this.type = sanction.type;
    this.reason = sanction.reason;
    this.startsAt = sanction.startsAt;
    this.endsAt = sanction.endsAt;
    this.inForce = sanction.isInForce(now);
    this.issuedBy = {
      id: sanction.issuedBy,
      username: issuerUsername,
      role: sanction.issuedByRole,
    };
    this.lifted = sanction.liftedAt
      ? {
          at: sanction.liftedAt,
          by: { id: sanction.liftedBy, username: lifterUsername },
          reason: sanction.liftReason,
        }
      : null;
  }
}
