import { Inject, Injectable } from '@nestjs/common';
import {
  CONTENT_REPORT_REPOSITORY,
  MODERATION_LOG,
  TRANSACTION_RUNNER,
} from '../../common/constants/injection-tokens.constants';
import type {
  ContentReportRepository,
  ModerationLog,
  TransactionRunner,
} from '../gateway';
import { DISMISS_MAX_REPORTS } from '../../domain/constants/content-report.constants';
import { ModerationEntry } from '../../domain/entities/ModerationEntry';
import { InvalidReportSelectionException } from '../../domain/exceptions/InvalidReportSelection.exception';
import { ReportsAlreadyHandledException } from '../../domain/exceptions/ReportsAlreadyHandled.exception';
import { ResourceNotFoundException } from '../../domain/exceptions/ResourceNotFound.exception';
import { ModerationPolicy } from '../../domain/policies/ModerationPolicy';
import { ActorVO } from '../../domain/value-objects/Actor.vo';
import { UuidGenerator } from '../../common/utils/UuidGenerator';

export interface DismissReportsRequest {
  actor: ActorVO;
  /** The reports the moderator saw on one content: only those are dismissed (decisions.md, PR 6). */
  reportIds: readonly string[];
  reason?: string;
}

/**
 * "Classer sans suite": the chosen reports, all about one content, are closed with no action on
 * the content. Rank is checked against the content's author (rule 2). The write is conditional:
 * only reports still pending are closed, so of two moderators deciding at once, the second gets
 * a 409. The decision and its log entry succeed or fail together (rule 5).
 */
@Injectable()
export class DismissReportsUseCase {
  constructor(
    @Inject(CONTENT_REPORT_REPOSITORY)
    private readonly reports: ContentReportRepository,
    @Inject(MODERATION_LOG) private readonly log: ModerationLog,
    @Inject(TRANSACTION_RUNNER) private readonly transaction: TransactionRunner,
  ) {}

  async execute({
    actor,
    reportIds,
    reason,
  }: DismissReportsRequest): Promise<void> {
    if (reportIds.length === 0 || reportIds.length > DISMISS_MAX_REPORTS) {
      throw new InvalidReportSelectionException(
        `Choose between 1 and ${DISMISS_MAX_REPORTS} reports.`,
      );
    }
    if (new Set(reportIds).size !== reportIds.length) {
      throw new InvalidReportSelectionException('A report is listed twice.');
    }

    const targets = await this.reports.findTargetsOf(reportIds);
    if (targets.length === 0) {
      throw new ResourceNotFoundException('No such reports');
    }
    if (targets.length > 1) {
      throw new InvalidReportSelectionException(
        'One decision covers the reports of one content.',
      );
    }
    const [{ target, author }] = targets;
    ModerationPolicy.assertCanActOn(actor, {
      userId: author.id,
      role: author.role,
    });

    const at = new Date();
    await this.transaction.run(async () => {
      const dismissed = await this.reports.dismiss(
        target,
        reportIds,
        actor.userId,
        at,
      );
      if (dismissed.length === 0) throw new ReportsAlreadyHandledException();

      await this.log.append(
        ModerationEntry.reportsDismissed({
          id: UuidGenerator.Generate(),
          actor,
          target,
          reportIds: dismissed,
          reason,
          at,
        }),
      );
    });
  }
}
