import type { RankedUser } from './moderation.types';
import type { StoredRole } from './role.types';

/** The roles the app appoints and removes. Super-admin goes through the GitHub workflow only. */
export type AppointableRole = Extract<StoredRole, 'moderator' | 'admin'>;

/** A person about to be appointed: their rank, and whether their voice is cut right now (D7). */
export interface AppointmentTarget extends RankedUser {
  isMuted: boolean;
}

/**
 * Which team members an actor sees in the « Équipe » tab, by role (decisions.md, PR 11).
 * Specification pattern: the policy decides, the repository applies it in SQL.
 */
export type TeamScope = readonly StoredRole[];
