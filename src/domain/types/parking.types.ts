import { Parking } from '../entities/Parking';
import { AvailabilityReport } from '../entities/AvailabilityReport';
import { ParkingScoreVO } from '../value-objects/ParkingScore.vo';

export interface FindNearByOptions {
  radius?: number;
  available?: boolean;
  minSpots?: number;
  verified?: boolean;
  /** Totally free or partially free only (decisions.md, 2026-12-05); absent: both. */
  pricing?: ParkingPricing;
  limit?: number;
}

export interface ParkingWithScore {
  parking: Parking;
  score: ParkingScoreVO;
  votesCount: number;
}

export interface NearbyParkingItem {
  parking: Parking;
  score: ParkingScoreVO;
  latestReport: AvailabilityReport | null;
  distanceMeters: number;
}

/** `parking`: a free car park; `street`: free spaces along a street (decisions.md, 2026-12-02). */
export type ParkingKind = 'parking' | 'street';

/** Totally free, or free under conditions (decisions.md, 2026-12-02). */
export type ParkingPricing = 'free' | 'partial';

export type WeekDay = 'mo' | 'tu' | 'we' | 'th' | 'fr' | 'sa' | 'su';

/**
 * A free time window, like OSM `fee:conditional=no @ (Mo-Sa 12:00-14:00)`. `to` before `from`
 * means it runs past midnight (19:00 → 09:00).
 */
export interface FreeWindow {
  days: WeekDay[];
  from: string;
  to: string;
}

export type ParkingRadius = 500 | 1000 | 2000 | 5000 | 10000;

export type ParkingSort = 'distance' | 'recent' | 'popularity';
