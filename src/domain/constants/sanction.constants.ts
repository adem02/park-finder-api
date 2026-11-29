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
