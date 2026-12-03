import { ApiProperty } from '@nestjs/swagger';
import { GetUserProfileResponse } from '../../../application/user/GetUserProfile.use-case';
import {
  CAPABILITIES,
  PERMISSIONS,
  ROLE_RANK,
} from '../../../domain/constants/role.constants';
import type { Permission, RoleName } from '../../../domain/types/role.types';

class ProfileUserDto {
  @ApiProperty({ example: 'a1b2c3' })
  id!: string;

  @ApiProperty({ example: 'johndoe' })
  username!: string;

  @ApiProperty({ example: 'john@example.com', required: false })
  email?: string;

  @ApiProperty({
    example: 'https://cdn.example.com/photo.jpg',
    required: false,
  })
  photoUrl?: string;
}

class ProfileStatsDto {
  @ApiProperty({ example: 14 }) parkingsAdded!: number;
  @ApiProperty({ example: 7 }) reportsCount!: number;
  @ApiProperty({ example: 23 }) votesCount!: number;
  @ApiProperty({ example: 2450 }) points!: number;
  @ApiProperty({ example: 12 }) level!: number;
  @ApiProperty({ example: 1300 }) nextLevelThreshold!: number;
  @ApiProperty({ example: 50 }) progressToNextLevel!: number;
  @ApiProperty({ example: 50 }) pointsToNextLevel!: number;
}

class ProfileBadgeDto {
  @ApiProperty() id!: string;
  @ApiProperty({ example: 'Explorer' }) name!: string;
  @ApiProperty() description!: string;
  @ApiProperty() iconUrl!: string;
}

class ProfileRankDto {
  @ApiProperty({ example: 42 }) rank!: number;
  @ApiProperty({ example: '5%' }) percentile!: string;
  @ApiProperty({ example: 1230 }) monthlyPoints!: number;
}

class ProfileRecentParkingDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ example: 9 }) score!: number;
  @ApiProperty({ example: 11 }) votesCount!: number;
}

class OwnSanctionDto {
  @ApiProperty({ description: 'Reference to give when contesting it by email' })
  id!: string;

  @ApiProperty({ enum: ['warning', 'mute'] })
  type!: string;

  @ApiProperty()
  reason!: string;

  @ApiProperty()
  startsAt!: Date;

  @ApiProperty({
    type: Date,
    nullable: true,
    description: 'Null for a warning, and for a mute with no end date',
  })
  endsAt!: Date | null;
}

class OwnContentDecisionDto {
  @ApiProperty({ enum: ['comment', 'photo', 'parking'] })
  kind!: string;

  @ApiProperty()
  parkingId!: string;

  @ApiProperty({ type: String, nullable: true })
  commentId!: string | null;

  @ApiProperty({ type: String, nullable: true })
  photoId!: string | null;

  @ApiProperty({
    description: 'hidden (comment, photo) or to_verify (parking)',
  })
  state!: 'hidden' | 'to_verify';

  @ApiProperty()
  reason!: string;

  @ApiProperty({ type: String, nullable: true })
  note!: string | null;

  @ApiProperty()
  decidedAt!: Date;
}

class OwnModerationDto {
  @ApiProperty({
    type: [OwnSanctionDto],
    description:
      'Mutes in force and warnings of the last 30 days (who issued them is not shown)',
  })
  sanctions!: OwnSanctionDto[];

  @ApiProperty({ type: [OwnContentDecisionDto] })
  decisions!: OwnContentDecisionDto[];
}

class CapabilityDto {
  @ApiProperty({ enum: CAPABILITIES })
  name!: string;

  @ApiProperty({ type: Date, nullable: true })
  expiresAt!: Date | null;
}

export class GetUserProfileOutputDTO {
  @ApiProperty({ type: ProfileUserDto })
  readonly user: ProfileUserDto;

  @ApiProperty({
    enum: Object.keys(ROLE_RANK),
    example: 'user',
    description: "Team role; 'user' when the person has none.",
  })
  readonly role: RoleName;

  @ApiProperty({
    enum: PERMISSIONS,
    isArray: true,
    example: [],
    description:
      'What the interface may show. The API checks every request again.',
  })
  readonly permissions: Permission[];

  @ApiProperty({
    type: [CapabilityDto],
    description:
      'Admin only: the capabilities in force, with their end date (null: no end). Empty for everyone else.',
  })
  readonly capabilities: CapabilityDto[];

  @ApiProperty({
    type: Number,
    nullable: true,
    example: null,
    description:
      'Team only: reported contents waiting in their queue that they may decide on. Null for everyone else.',
  })
  readonly pendingReports: number | null;

  @ApiProperty({
    type: OwnModerationDto,
    description:
      'The "Modération" panel: sanctions and decisions on one’s own contents',
  })
  readonly moderation: OwnModerationDto;

  @ApiProperty({ type: ProfileStatsDto })
  readonly stats: ProfileStatsDto;

  @ApiProperty({ type: [ProfileBadgeDto] })
  readonly badges: ProfileBadgeDto[];

  @ApiProperty({ type: ProfileRankDto, nullable: true })
  readonly rank: ProfileRankDto | null;

  @ApiProperty({ type: [ProfileRecentParkingDto] })
  readonly recentParkings: ProfileRecentParkingDto[];

  constructor(response: GetUserProfileResponse) {
    const { user, actor, stats, badges, rank, recentParkings } = response;

    this.user = {
      id: user.id,
      username: user.username,
      email: user.email,
      photoUrl: user.photoUrl,
    };

    this.role = actor.role.name;
    this.permissions = [...actor.permissions()];
    this.capabilities = actor.capabilities.map((grant) => ({
      name: grant.capability,
      expiresAt: grant.expiresAt,
    }));
    this.pendingReports = response.pendingReports;
    this.moderation = {
      sanctions: response.moderation.sanctions.map((sanction) => ({
        id: sanction.id,
        type: sanction.type,
        reason: sanction.reason,
        startsAt: sanction.startsAt,
        endsAt: sanction.endsAt,
      })),
      decisions: response.moderation.decisions.flatMap(
        ({ target, decision }) =>
          decision
            ? [
                {
                  kind: target.kind,
                  parkingId: target.parkingId,
                  commentId:
                    target.kind === 'comment' ? target.commentId : null,
                  photoId: target.kind === 'photo' ? target.photoId : null,
                  state:
                    target.kind === 'parking'
                      ? ('to_verify' as const)
                      : ('hidden' as const),
                  reason: decision.reason,
                  note: decision.note,
                  decidedAt: decision.decidedAt,
                },
              ]
            : [],
      ),
    };

    this.stats = {
      parkingsAdded: stats.parkingsAdded,
      reportsCount: stats.reportsCount,
      votesCount: stats.votesCount,
      points: user.pointsBalance.points,
      level: user.pointsBalance.level,
      nextLevelThreshold: user.pointsBalance.nextLevelThreshold,
      progressToNextLevel: user.pointsBalance.progressToNextLevel,
      pointsToNextLevel: user.pointsBalance.pointsToNextLevel,
    };

    const roleBadge = actor.role.badge();
    this.badges = [
      ...badges.map((badge) => ({
        id: badge.id,
        name: badge.name,
        description: badge.description,
        iconUrl: badge.iconUrl,
      })),
      ...(roleBadge ? [{ ...roleBadge, iconUrl: '' }] : []),
    ];

    this.rank = rank
      ? {
          rank: rank.rank,
          percentile: rank.percentile,
          monthlyPoints: rank.monthlyPoints,
        }
      : null;

    this.recentParkings = recentParkings.map(
      ({ parking, score, votesCount }) => ({
        id: parking.id,
        name: parking.name,
        score: score.netScore,
        votesCount,
      }),
    );
  }
}
