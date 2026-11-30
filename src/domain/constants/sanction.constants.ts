import { ROLE_RANK } from './role.constants';

export const MUTE_DURATION_HOURS = {
  '24h': 24,
  '7d': 7 * 24,
  '30d': 30 * 24,
  indefinite: null,
} as const;

export const MAX_MUTE_HOURS = {
  user: 0,
  moderator: 7 * 24,
  admin: 30 * 24,
  super_admin: null,
} as const satisfies Record<keyof typeof ROLE_RANK, number | null>;

/** Phase 1: a warning (no effect, shown to the person) and a mute (no comment, no photo). */
export const SANCTION_TYPES = ['warning', 'mute'] as const;

/** How long a warning shows in the person's "Modération" panel (decisions.md, PR 8). */
export const WARNING_VISIBLE_DAYS = 30;

/** The reason given to the person: required, at most this long. */
export const SANCTION_REASON_MAX_LENGTH = 500;
