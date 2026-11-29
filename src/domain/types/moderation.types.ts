import type { RoleVO } from '../value-objects/Role.vo';

export interface RankedUser {
  userId: string;
  role: RoleVO;
}

export type ModerationTarget = RankedUser;

export type DecisionAuthor = RankedUser;
