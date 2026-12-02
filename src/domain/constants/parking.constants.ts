import {
  ParkingKind,
  ParkingPricing,
  ParkingRadius,
  WeekDay,
} from '../types/parking.types';

export const PARKING_NAME_MIN_LENGTH = 3;
export const PARKING_NAME_MAX_LENGTH = 100;
export const PARKING_TOTAL_SPOTS_MIN = 1;
export const PARKING_TOTAL_SPOTS_MAX = 1000;
export const PARKING_MAX_PHOTOS = 3;
export const MODERATION_THRESHOLD = -5;
export const VERIFIED_THRESHOLD = 10;
/** A new parking is refused within this distance of an existing one. */
export const DUPLICATE_PARKING_RADIUS_METERS = 50;
export const PARKING_KINDS = [
  'parking',
  'street',
] as const satisfies readonly ParkingKind[];
export const DEFAULT_PARKING_KIND: ParkingKind = 'parking';
/**
 * Duplicate radius by kind of the new spot: street spaces a few metres apart are legitimate,
 * two car parks within 50 m are not.
 */
export const DUPLICATE_RADIUS_BY_KIND: Record<ParkingKind, number> = {
  parking: DUPLICATE_PARKING_RADIUS_METERS,
  street: 15,
};
export const PARKING_PRICINGS = [
  'free',
  'partial',
] as const satisfies readonly ParkingPricing[];
export const WEEK_DAYS = [
  'mo',
  'tu',
  'we',
  'th',
  'fr',
  'sa',
  'su',
] as const satisfies readonly WeekDay[];
/** Bounds of the partial-free conditions (decisions.md, 2026-12-02). */
export const FREE_FIRST_MINUTES = { min: 5, max: 240 };
export const MAX_STAY_MINUTES = { min: 15, max: 1440 };
export const FREE_WINDOWS_MAX = 3;
/** 24-hour clock, 00:00 to 23:59. */
export const TIME_OF_DAY_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export const PARKING_RADIUS_VALUES: ParkingRadius[] = [
  500, 1000, 2000, 5000, 10000,
];

export const NearbyParkLimitByRadius = (radius: ParkingRadius): number => {
  switch (radius) {
    case 500:
      return 10;
    case 1000:
      return 15;
    case 2000:
      return 20;
    case 5000:
      return 50;
    case 10000:
      return 100;
  }
};
