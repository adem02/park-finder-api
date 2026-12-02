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
import type { Sanction } from './Sanction';
import { Capability, CapabilityGrant, RoleName } from '../types/role.types';
import type { AppointableRole } from '../types/team.types';
import { ActorVO } from '../value-objects/Actor.vo';
import { WorkflowOperatorVO } from '../value-objects/WorkflowOperator.vo';

/** What applying or undoing a decision is called in the log, per kind of content. */
const APPLIED_ACTION = {
  comment: 'comment.hidden',
  photo: 'photo.hidden',
  parking: 'parking.flagged',
} as const satisfies Record<ContentReportTarget['kind'], ModerationAction>;

const UNDONE_ACTION = {
  comment: 'comment.restored',
  photo: 'photo.restored',
  parking: 'parking.unflagged',
} as const satisfies Record<ContentReportTarget['kind'], ModerationAction>;

const APPOINTED_ACTION = {
  moderator: 'moderator.appointed',
  admin: 'admin.appointed',
} as const satisfies Record<AppointableRole, ModerationAction>;

const REMOVED_ACTION = {
  moderator: 'moderator.removed',
  admin: 'admin.removed',
} as const satisfies Record<AppointableRole, ModerationAction>;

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
   * A moderation decision applied: a comment or a photo hidden, a parking marked "à vérifier".
   * Keeps the reason code and the note, how many pending reports it closed, never a copy of the
   * content.
   */
  static contentModerated({
    id,
    actor,
    target,
    decision,
    closedReports,
  }: {
    id: string;
    actor: ActorVO;
    target: ContentReportTarget;
    decision: ModerationDecisionVO;
    closedReports: number;
  }): ModerationEntry {
    return new ModerationEntry(
      id,
      actor.userId,
      actor.role.name,
      APPLIED_ACTION[target.kind],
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

  /** A moderation decision undone (shown again, no longer "à vérifier"); keeps who had taken it. */
  static moderationUndone({
    id,
    actor,
    target,
    undone,
    reason,
    at,
  }: {
    id: string;
    actor: ActorVO;
    target: ContentReportTarget;
    undone: ModerationDecisionVO;
    reason?: string;
    at: Date;
  }): ModerationEntry {
    return new ModerationEntry(
      id,
      actor.userId,
      actor.role.name,
      UNDONE_ACTION[target.kind],
      target.kind,
      ModerationEntry.targetIdOf(target),
      ModerationEntry.normalizeReason(reason),
      at,
      { parkingId: target.parkingId, decidedBy: undone.decidedBy },
    );
  }

  /** A warning or a mute issued: about the person, with the reason shown to them and when it ends. */
  static sanctionIssued({
    id,
    actor,
    sanction,
  }: {
    id: string;
    actor: ActorVO;
    sanction: Sanction;
  }): ModerationEntry {
    return new ModerationEntry(
      id,
      actor.userId,
      actor.role.name,
      sanction.type === 'mute' ? 'user.muted' : 'user.warned',
      'user',
      sanction.userId,
      sanction.reason,
      sanction.startsAt,
      {
        sanctionId: sanction.id,
        endsAt: sanction.endsAt?.toISOString() ?? 'none',
      },
    );
  }

  /** A sanction lifted before its end (an accepted appeal is one: reason "recours accepté"). */
  static sanctionLifted({
    id,
    actor,
    sanction,
    reason,
    at,
  }: {
    id: string;
    actor: ActorVO;
    sanction: Sanction;
    reason?: string;
    at: Date;
  }): ModerationEntry {
    return new ModerationEntry(
      id,
      actor.userId,
      actor.role.name,
      'sanction.lifted',
      'user',
      sanction.userId,
      ModerationEntry.normalizeReason(reason),
      at,
      { sanctionId: sanction.id, issuedBy: sanction.issuedBy },
    );
  }

  /**
   * Someone appointed moderator or admin. Keeps the role they had before when it was not "user"
   * (a moderator promoted to admin), like the workflow does for a super-admin.
   */
  static appointed(
    params: ActionOnUser & { role: AppointableRole; previousRole: RoleName },
  ): ModerationEntry {
    return ModerationEntry.onUser(
      APPOINTED_ACTION[params.role],
      params,
      params.previousRole === 'user'
        ? null
        : { previousRole: params.previousRole },
    );
  }

  /** A moderator or an admin taken back to a plain user. */
  static removed(
    params: ActionOnUser & { role: AppointableRole },
  ): ModerationEntry {
    return ModerationEntry.onUser(REMOVED_ACTION[params.role], params);
  }

  /**
   * A capability granted to an admin, or its end date changed. The end date is kept here: it is
   * the trace of the expiry (decisions.md, PR 12), no entry is written when it passes.
   */
  static capabilityGranted(
    params: ActionOnUser & { grant: CapabilityGrant },
  ): ModerationEntry {
    return ModerationEntry.onUser('capability.granted', params, {
      capability: params.grant.capability,
      expiresAt: params.grant.expiresAt?.toISOString() ?? 'none',
    });
  }

  static capabilityRevoked(
    params: ActionOnUser & { capability: Capability },
  ): ModerationEntry {
    return ModerationEntry.onUser('capability.revoked', params, {
      capability: params.capability,
    });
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
    metadata: ModerationMetadata | null = null,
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
      metadata,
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
