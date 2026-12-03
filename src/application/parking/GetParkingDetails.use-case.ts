import { Inject, Injectable } from '@nestjs/common';
import type { VoteCounts } from '../gateway/Vote.repository';
import {
  AVAILABILITY_REPOSITORY,
  COMMENT_REPOSITORY,
  PARKING_PHOTO_REPOSITORY,
  PARKING_REPOSITORY,
  VOTE_REPOSITORY,
} from '../../common/constants/injection-tokens.constants';
import type {
  AvailabilityRepository,
  CommentRepository,
  ParkingPhotoRepository,
  ParkingRepository,
  VoteRepository,
} from '../gateway';
import { Parking } from '../../domain/entities/Parking';
import { AvailabilityReport } from '../../domain/entities/AvailabilityReport';
import { Vote } from '../../domain/entities/Vote';
import { Comment } from '../../domain/entities/Comment';
import { ResourceNotFoundException } from '../../domain/exceptions/ResourceNotFound.exception';
import { COMMENTS_RECENT_LIMIT } from '../../domain/constants/comment.constants';
import { ModerationPolicy } from '../../domain/policies/ModerationPolicy';
import type { ModerationReason } from '../../domain/types/content-report.types';
import { ResolveActorUseCase } from '../auth/ResolveActor.use-case';

export interface GetParkingDetailsRequest {
  id: string;
  userId?: string;
}

/** A photo of the parking, and whether the requesting user posted it (so they can remove it). */
export interface ParkingPhotoItem {
  id: string;
  url: string;
  isMine: boolean;
  /** Hidden by the team: only its author and the team get it, with the reason. */
  moderation: { reason: ModerationReason; note: string | null } | null;
}

export interface GetParkingDetailsResponse {
  parking: Parking;
  photoItems: ParkingPhotoItem[];
  latestReport: AvailabilityReport | null;
  /** Counted by the database (no vote rows loaded). */
  voteCounts: VoteCounts;
  userVote: Vote | null;
  recentComments: Comment[];
}

@Injectable()
export class GetParkingDetailsUseCase {
  constructor(
    @Inject(PARKING_REPOSITORY)
    private readonly parkingRepository: ParkingRepository,
    @Inject(AVAILABILITY_REPOSITORY)
    private readonly availabilityRepository: AvailabilityRepository,
    @Inject(VOTE_REPOSITORY)
    private readonly voteRepository: VoteRepository,
    @Inject(COMMENT_REPOSITORY)
    private readonly commentRepository: CommentRepository,
    @Inject(PARKING_PHOTO_REPOSITORY)
    private readonly parkingPhotoRepository: ParkingPhotoRepository,
    private readonly resolveActor: ResolveActorUseCase,
  ) {}

  async execute(
    request: GetParkingDetailsRequest,
  ): Promise<GetParkingDetailsResponse> {
    // The parking and who is asking, read together: one round trip less (audit Slow 4G, lot 3).
    const [parking, actor] = await Promise.all([
      this.parkingRepository.findById(request.id),
      request.userId
        ? this.resolveActor.execute({ userId: request.userId })
        : Promise.resolve(null),
    ]);

    if (!parking) {
      throw new ResourceNotFoundException(
        `Parking with id ${request.id} not found.`,
      );
    }

    const [latestReport, voteCounts, userVote, recentComments, photos] =
      await Promise.all([
        this.availabilityRepository.findLatestByParkingId(request.id),
        this.voteRepository.countByParkingId(request.id),
        request.userId
          ? this.voteRepository.findByParkingIdAndUserId(
              request.id,
              request.userId,
            )
          : Promise.resolve(null),
        this.commentRepository.findRecentByParkingId(
          request.id,
          COMMENTS_RECENT_LIMIT,
          ModerationPolicy.viewerOf(actor, 'comment'),
        ),
        this.parkingPhotoRepository.findByParkingId(
          request.id,
          ModerationPolicy.viewerOf(actor, 'photo'),
        ),
      ]);

    return {
      parking,
      photoItems: photos.map((photo) => ({
        id: photo.id,
        url: photo.url,
        isMine: photo.addedById === request.userId,
        moderation: photo.moderation
          ? { reason: photo.moderation.reason, note: photo.moderation.note }
          : null,
      })),
      latestReport,
      voteCounts,
      userVote,
      recentComments,
    };
  }
}
