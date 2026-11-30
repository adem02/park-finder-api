import {
  MODERATION_REASON_MAX_LENGTH,
  WORKFLOW_ACTOR_ROLE,
} from '../constants/moderation.constants';
import { InvalidModerationReasonException } from '../exceptions/InvalidModerationReason.exception';
import {
  ModerationAction,
  ModerationActorRole,
  ModerationMetadata,
  ModerationTargetType,
} from '../types/moderation.types';
import type { ContentReportTarget } from '../types/content-report.types';
import type { ModerationDecisionVO } from '../value-objects/ModerationDecision.vo';
import { RoleName } from '../types/role.types';
import { ActorVO } from '../value-objects/Actor.vo';
import { WorkflowOperatorVO } from '../value-objects/WorkflowOperator.vo';

interface WorkflowActionOnUser {
  id: string;
  operator: WorkflowOperatorVO;
  targetUserId: string;
  at: Date;
}

interface ActionOnUser {
  id: string;
  actor: ActorVO;
  targetUserId: string;
  reason?: string;
  at: Date;
}

/**
 * One line of the audit log: who did what, on what, why, when. Written once, never changed.
 * Keeps ids and the reason, never a copy of the moderated content (purged after a year).
 */
export class ModerationEntry {
  private constructor(
    readonly id: string,
    readonly actor: string,
    readonly actorRole: ModerationActorRole,
    readonly action: ModerationAction,
    readonly targetType: ModerationTargetType,
    readonly targetId: string,
    readonly reason: string | null,
    readonly createdAt: Date,
    readonly metadata: ModerationMetadata | null = null,
  ) {}

  /**
   * Reports on one content dismissed in one decision. The entry is about the content (its kind and
   * id) and keeps the ids of the reports actually dismissed, never a copy of the content.
   */
  static reportsDismissed({
    id,
    actor,
    target,
    reportIds,
    reason,
    at,
  }: {
    id: string;
    actor: ActorVO;
    target: ContentReportTarget;
    reportIds: readonly string[];
    reason?: string;
    at: Date;
  }): ModerationEntry {
    return new ModerationEntry(
      id,
      actor.userId,
      actor.role.name,
      'reports.dismissed',
      target.kind,
      ModerationEntry.targetIdOf(target),
      ModerationEntry.normalizeReason(reason),
      at,
      {
        parkingId: target.parkingId,
        reportIds: reportIds.join(','),
        count: String(reportIds.length),
      },
    );
  }

  /**
   * A comment or a photo hidden. Keeps the reason code and the note, how many pending reports the
   * decision closed, never a copy of the content.
   */
  static contentHidden({
    id,
    actor,
    target,
    decision,
    closedReports,
  }: {
    id: string;
    actor: ActorVO;
    target: Extract<ContentReportTarget, { kind: 'comment' | 'photo' }>;
    decision: ModerationDecisionVO;
    closedReports: number;
  }): ModerationEntry {
    return new ModerationEntry(
      id,
      actor.userId,
      actor.role.name,
      target.kind === 'comment' ? 'comment.hidden' : 'photo.hidden',
      target.kind,
      ModerationEntry.targetIdOf(target),
      decision.note,
      decision.decidedAt,
      {
        parkingId: target.parkingId,
        reasonCode: decision.reason,
        closedReports: String(closedReports),
      },
    );
  }

  /** A hidden comment or photo shown again; keeps who had hidden it. */
  static contentRestored({
    id,
    actor,
    target,
    undone,
    reason,
    at,
  }: {
    id: string;
    actor: ActorVO;
    target: Extract<ContentReportTarget, { kind: 'comment' | 'photo' }>;
    undone: ModerationDecisionVO;
    reason?: string;
    at: Date;
  }): ModerationEntry {
    return new ModerationEntry(
      id,
      actor.userId,
      actor.role.name,
      target.kind === 'comment' ? 'comment.restored' : 'photo.restored',
      target.kind,
      ModerationEntry.targetIdOf(target),
      ModerationEntry.normalizeReason(reason),
      at,
      { parkingId: target.parkingId, hiddenBy: undone.decidedBy },
    );
  }

  static moderatorAppointed(params: ActionOnUser): ModerationEntry {
    return ModerationEntry.onUser('moderator.appointed', params);
  }

  static moderatorRemoved(params: ActionOnUser): ModerationEntry {
    return ModerationEntry.onUser('moderator.removed', params);
  }

  /** Logs the role the user had before, since the workflow replaces a lower role. */
  static superAdminGranted(
    params: WorkflowActionOnUser & { previousRole: RoleName },
  ): ModerationEntry {
    return ModerationEntry.byWorkflow('super_admin.granted', params, {
      previousRole: params.previousRole,
    });
  }

  static superAdminRevoked(params: WorkflowActionOnUser): ModerationEntry {
    return ModerationEntry.byWorkflow('super_admin.revoked', params, {});
  }

  private static byWorkflow(
    action: ModerationAction,
    { id, operator, targetUserId, at }: WorkflowActionOnUser,
    metadata: Record<string, string>,
  ): ModerationEntry {
    return new ModerationEntry(
      id,
      operator.actor,
      WORKFLOW_ACTOR_ROLE,
      action,
      'user',
      targetUserId,
      null,
      at,
      { runId: operator.runId, ...metadata },
    );
  }

  private static onUser(
    action: ModerationAction,
    { id, actor, targetUserId, reason, at }: ActionOnUser,
  ): ModerationEntry {
    return new ModerationEntry(
      id,
      actor.userId,
      actor.role.name,
      action,
      'user',
      targetUserId,
      ModerationEntry.normalizeReason(reason),
      at,
    );
  }

  private static targetIdOf(target: ContentReportTarget): string {
    switch (target.kind) {
      case 'parking':
        return target.parkingId;
      case 'comment':
        return target.commentId;
      case 'photo':
        return target.photoId;
    }
  }

  private static normalizeReason(reason: string | undefined): string | null {
    const trimmed = reason?.trim();
    if (!trimmed) return null;
    if (trimmed.length > MODERATION_REASON_MAX_LENGTH) {
      throw new InvalidModerationReasonException(
        `A reason must be at most ${MODERATION_REASON_MAX_LENGTH} characters long.`,
      );
    }

    return trimmed;
  }
}
