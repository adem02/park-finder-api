import { Inject, Injectable } from '@nestjs/common';
import { CONTENT_REPORT_REPOSITORY } from '../../common/constants/injection-tokens.constants';
import type {
  ContentReportRepository,
  ReportedContent,
  ReportQueueCursor,
} from '../gateway';
import { ModerationPolicy } from '../../domain/policies/ModerationPolicy';
import type { ReportQueueAccess } from '../../domain/types/content-report.types';
import { ActorVO } from '../../domain/value-objects/Actor.vo';

export interface ListReportQueueRequest {
  actor: ActorVO;
  cursor: ReportQueueCursor | null;
  limit: number;
}

export interface ReportQueueItem extends ReportedContent {
  access: ReportQueueAccess;
}

export interface ListReportQueueResponse {
  items: ReportQueueItem[];
  nextCursor: ReportQueueCursor | null;
}

/**
 * The actor's moderation queue. The policy decides whose content it holds (queueScope), the
 * repository filters by it so pages stay right, and each content is checked again against the
 * same policy (queueAccess) before leaving: a content outside the actor's reach never shows.
 */
@Injectable()
export class ListReportQueueUseCase {
  constructor(
    @Inject(CONTENT_REPORT_REPOSITORY)
    private readonly reports: ContentReportRepository,
  ) {}

  async execute({
    actor,
    cursor,
    limit,
  }: ListReportQueueRequest): Promise<ListReportQueueResponse> {
    const scope = ModerationPolicy.queueScope(actor);
    const page = await this.reports.findQueue(scope, cursor, limit + 1);

    const hasMore = page.length > limit;
    const contents = hasMore ? page.slice(0, limit) : page;
    const last = contents.at(-1);

    const items = contents.flatMap((content): ReportQueueItem[] => {
      const access = ModerationPolicy.queueAccess(actor, {
        userId: content.author.id,
        role: content.author.role,
      });
      return access === null ? [] : [{ ...content, access }];
    });

    return {
      items,
      nextCursor:
        hasMore && last
          ? {
              oldestReportedAt: last.oldestReportedAt,
              parkingId: last.target.parkingId,
              commentId:
                last.target.kind === 'comment' ? last.target.commentId : null,
              photoId:
                last.target.kind === 'photo' ? last.target.photoId : null,
            }
          : null,
    };
  }
}
