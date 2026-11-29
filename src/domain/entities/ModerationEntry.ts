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
