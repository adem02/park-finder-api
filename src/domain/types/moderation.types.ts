import {
  MODERATION_ACTIONS,
  MODERATION_TARGET_TYPES,
} from '../constants/moderation.constants';
import type { RoleVO } from '../value-objects/Role.vo';

export interface RankedUser {
  userId: string;
  role: RoleVO;
}

export type ModerationTarget = RankedUser;

export type DecisionAuthor = RankedUser;

export type ModerationAction = (typeof MODERATION_ACTIONS)[number];

export type ModerationTargetType = (typeof MODERATION_TARGET_TYPES)[number];
