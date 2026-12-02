import type { RoleName, StoredRole } from '../../domain/types/role.types';
import type { TeamScope } from '../../domain/types/team.types';

/** Who gave the role: a member of the team (null username: account deleted since), or the workflow. */
export type TeamGrantor =
  | { kind: 'user'; id: string; username: string | null }
  | { kind: 'workflow'; login: string };

export interface TeamMemberItem {
  userId: string;
  username: string;
  role: StoredRole;
  grantedAt: Date;
  grantedBy: TeamGrantor;
}

export interface UserSearchItem {
  userId: string;
  username: string;
  role: RoleName;
  /** A mute in force right now (D7: they cannot be appointed). */
  isMuted: boolean;
}

/**
 * Read side of the « Équipe » tab (CQRS, like ModerationLogReader): who is in the team, and finding
 * a person to appoint. Never an e-mail.
 */
export interface TeamReader {
  /** Members whose role is in the scope, highest rank first, then by username. */
  listMembers(scope: TeamScope): Promise<TeamMemberItem[]>;
  /**
   * Accounts whose username starts with `prefix` (case-insensitive, wildcards taken literally),
   * without the system account and deleted accounts, by username.
   */
  searchUsers(prefix: string, limit: number): Promise<UserSearchItem[]>;
}
