import {
  MODERATION_ACTIONS,
  MODERATION_TARGET_TYPES,
  WORKFLOW_ACTOR_ROLE,
} from '../constants/moderation.constants';
import type { RoleName } from './role.types';
import type { RoleVO } from '../value-objects/Role.vo';

export interface RankedUser {
  userId: string;
  role: RoleVO;
}

export type ModerationTarget = RankedUser;

export type DecisionAuthor = RankedUser;

export type ModerationAction = (typeof MODERATION_ACTIONS)[number];

export type ModerationTargetType = (typeof MODERATION_TARGET_TYPES)[number];

/** Who acted, as logged: a team role, or the GitHub workflow that manages super-admins. */
export type ModerationActorRole = RoleName | typeof WORKFLOW_ACTOR_ROLE;

/**
 * Which log entries an actor reads (moderation-domain.md, « Lire le journal »): all of them, or
 * only their own. Specification pattern: the policy decides, the repository applies it in SQL.
 */
export type ModerationLogScope =
  | { kind: 'all' }
  | { kind: 'own'; actorId: string };

/** Extra facts kept with a log entry (workflow run id, previous role...): ids and short values only. */
export type ModerationMetadata = Readonly<Record<string, string>>;
