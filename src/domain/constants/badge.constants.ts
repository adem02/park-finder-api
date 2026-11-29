import { BadgeType } from '../types/badge.types';

export interface BadgeCatalog {
  /** Row id in the `badges` table. */
  id: string;
  name: string;
  description: string;
  criteria: BadgeType;
  threshold: number;
}

export const BADGE_CATALOG = {
  parkings_added: {
    id: 'badge-explorer',
    name: 'Explorer',
    description: '10 parkings ajoutés',
    criteria: 'parkings_added',
    threshold: 10,
  },
  votes_positive_ratio: {
    id: 'badge-precise',
    name: 'Precise',
    description: '90 % de votes positifs sur vos parkings',
    criteria: 'votes_positive_ratio',
    threshold: 90,
  },
} as const satisfies Record<BadgeType, BadgeCatalog>;
// Initial values only: migration 0005 inserted them, and the `badges` table is the source of truth
// from then on (the super-admin will edit badges in phase 3). The code keeps the logic of each
// criteria type (CheckBadges). A new badge needs a migration that inserts its row.

/** Shown to every team member (moderator and above), never stored: see RoleVO.badge(). */
export const GUARDIAN_BADGE = {
  id: 'role-guardian',
  name: 'Gardien',
  description: 'Membre de l’équipe de modération',
} as const;
