import { Inject, Injectable } from '@nestjs/common';
import { MODERATION_LOG_READER } from '../../common/constants/injection-tokens.constants';
import type {
  ModerationLogCursor,
  ModerationLogFilters,
  ModerationLogItem,
  ModerationLogReader,
} from '../gateway';
import { ModerationPolicy } from '../../domain/policies/ModerationPolicy';
import { ActorVO } from '../../domain/value-objects/Actor.vo';

export interface ListModerationLogRequest {
  actor: ActorVO;
  filters: ModerationLogFilters;
  cursor: ModerationLogCursor | null;
  limit: number;
}

export interface ListModerationLogResponse {
  items: ModerationLogItem[];
  nextCursor: ModerationLogCursor | null;
}

/**
 * The audit log, newest first. The policy decides which entries the actor reads (logScope), the
 * repository filters by it so pages stay right, and each entry is checked again before leaving.
 * Reading the log is not itself logged (only the personal data access is, D8).
 */
@Injectable()
export class ListModerationLogUseCase {
  constructor(
    @Inject(MODERATION_LOG_READER)
    private readonly log: ModerationLogReader,
  ) {}

  async execute({
    actor,
    filters,
    cursor,
    limit,
  }: ListModerationLogRequest): Promise<ListModerationLogResponse> {
    const scope = ModerationPolicy.logScope(actor);
    const page = await this.log.findPage(scope, filters, cursor, limit + 1);

    const hasMore = page.length > limit;
    const entries = hasMore ? page.slice(0, limit) : page;
    const last = entries.at(-1);

    return {
      items: entries.filter((entry) =>
        ModerationPolicy.canReadLogEntry(actor, entry.actor.id),
      ),
      nextCursor:
        hasMore && last ? { createdAt: last.createdAt, id: last.id } : null,
    };
  }
}
