import { Inject, Injectable } from '@nestjs/common';
import {
  CONTENT_REPORT_REPOSITORY,
  MODERATED_CONTENT_REPOSITORY,
  MODERATION_LOG,
  TRANSACTION_RUNNER,
  USER_ROLE_REPOSITORY,
} from '../../common/constants/injection-tokens.constants';
import type {
  ContentReportRepository,
  ModeratedContentRepository,
  ModerationLog,
  TransactionRunner,
  UserRoleRepository,
} from '../gateway';
import { ModerationEntry } from '../../domain/entities/ModerationEntry';
import { ResourceNotFoundException } from '../../domain/exceptions/ResourceNotFound.exception';
import { ModerationPolicy } from '../../domain/policies/ModerationPolicy';
import type { ModeratableTarget } from '../../domain/types/content-moderation.types';
import { ActorVO } from '../../domain/value-objects/Actor.vo';
import { ModerationDecisionVO } from '../../domain/value-objects/ModerationDecision.vo';
import { UuidGenerator } from '../../common/utils/UuidGenerator';

export interface ModerateContentRequest {
  actor: ActorVO;
  target: ModeratableTarget;
  reason: string;
  note?: string;
}

/**
 * Applies a moderation decision: a comment or a photo is hidden (never deleted: rule 6), a parking
 * is marked "à vérifier" (it stays shown, with a banner). Rank is checked against the content's
 * author (rule 2). Already decided: nothing changes, nothing is logged (idempotent PUT). The
 * decision, the closing of every pending report on the content and the log entry succeed or
 * fail together (rule 5).
 */
@Injectable()
export class ModerateContentUseCase {
  constructor(
    @Inject(MODERATED_CONTENT_REPOSITORY)
    private readonly contents: ModeratedContentRepository,
    @Inject(USER_ROLE_REPOSITORY) private readonly roles: UserRoleRepository,
    @Inject(CONTENT_REPORT_REPOSITORY)
    private readonly reports: ContentReportRepository,
    @Inject(MODERATION_LOG) private readonly log: ModerationLog,
    @Inject(TRANSACTION_RUNNER) private readonly transaction: TransactionRunner,
  ) {}

  async execute({
    actor,
    target,
    reason,
    note,
  }: ModerateContentRequest): Promise<void> {
    const content = await this.contents.find(target);
    if (!content) throw new ResourceNotFoundException(`No such ${target.kind}`);

    ModerationPolicy.assertCanActOn(actor, {
      userId: content.authorId,
      role: await this.roles.findRoleOf(content.authorId),
    });
    // Validated before writing anything: a bad reason is a 400, not a rolled-back half-action.
    const decision = ModerationDecisionVO.forKind(target.kind, {
      actor,
      reason,
      note,
      at: new Date(),
    });
    if (content.decision) return;

    await this.transaction.run(async () => {
      // Conditional: of two moderators hiding at once, the second changes nothing.
      if (!(await this.contents.applyDecision(target, decision))) return;

      const closedReports = await this.reports.closePending(
        content.target,
        actor.userId,
        decision.decidedAt,
      );
      await this.log.append(
        ModerationEntry.contentModerated({
          id: UuidGenerator.Generate(),
          actor,
          target: content.target,
          decision,
          closedReports,
        }),
      );
    });
  }
}
