import { Inject, Injectable } from '@nestjs/common';
import {
  COMMENT_REPOSITORY,
  CONTENT_REPORT_REPOSITORY,
  PARKING_PHOTO_REPOSITORY,
  PARKING_REPOSITORY,
} from '../../common/constants/injection-tokens.constants';
import type {
  CommentRepository,
  ContentReportRepository,
  ParkingPhotoRepository,
  ParkingRepository,
} from '../gateway';
import { ContentReport } from '../../domain/entities/ContentReport';
import { AlreadyReportedException } from '../../domain/exceptions/AlreadyReported.exception';
import { ResourceNotFoundException } from '../../domain/exceptions/ResourceNotFound.exception';
import { ContentReportTarget } from '../../domain/types/content-report.types';
import { UuidGenerator } from '../../common/utils/UuidGenerator';

export interface ReportContentRequest {
  reporterId: string;
  target: ContentReportTarget;
  reason: string;
  details?: string;
}

/**
 * « Signaler un problème » on a parking, a comment or a photo. No points (decision 3b).
 * A comment or photo must belong to the parking in the URL, or it is not found.
 */
@Injectable()
export class ReportContentUseCase {
  constructor(
    @Inject(PARKING_REPOSITORY) private readonly parkings: ParkingRepository,
    @Inject(COMMENT_REPOSITORY) private readonly comments: CommentRepository,
    @Inject(PARKING_PHOTO_REPOSITORY)
    private readonly photos: ParkingPhotoRepository,
    @Inject(CONTENT_REPORT_REPOSITORY)
    private readonly reports: ContentReportRepository,
  ) {}

  async execute(request: ReportContentRequest): Promise<void> {
    const authorId = await this.authorOf(request.target);

    const report = ContentReport.file({
      id: UuidGenerator.Generate(),
      reporterId: request.reporterId,
      authorId,
      target: request.target,
      reason: request.reason,
      details: request.details,
      at: new Date(),
    });

    if (!(await this.reports.file(report))) {
      throw new AlreadyReportedException();
    }
  }

  /**
   * Loads the target (404 if missing, not on this parking, or hidden: the team already decided, and
   * a hidden content is not shown to the public) and returns who posted it.
   */
  private async authorOf(target: ContentReportTarget): Promise<string> {
    const parking = await this.parkings.findById(target.parkingId);
    if (!parking) throw this.notFound('Parking', target.parkingId);

    if (target.kind === 'comment') {
      const comment = await this.comments.findById(target.commentId);
      if (
        !comment ||
        comment.parking.id !== target.parkingId ||
        comment.isHidden()
      ) {
        throw this.notFound('Comment', target.commentId);
      }
      return comment.author.id;
    }

    if (target.kind === 'photo') {
      const photo = await this.photos.findById(target.photoId);
      if (!photo || photo.parkingId !== target.parkingId || photo.moderation) {
        throw this.notFound('Photo', target.photoId);
      }
      return photo.addedById;
    }

    return parking.addedBy.id;
  }

  private notFound(what: string, id: string): ResourceNotFoundException {
    return new ResourceNotFoundException(`${what} with id ${id} not found`);
  }
}
