import {
  MUTE_DURATION_HOURS,
  SANCTION_TYPES,
} from '../constants/sanction.constants';

export type MuteDuration = keyof typeof MUTE_DURATION_HOURS;

export type SanctionType = (typeof SANCTION_TYPES)[number];
