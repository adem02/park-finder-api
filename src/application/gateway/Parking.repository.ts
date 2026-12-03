import { CoordinatesVO } from '../../domain/value-objects/Coordinates.vo';
import { Parking } from '../../domain/entities/Parking';
import {
  FindNearByOptions,
  NearbyParkingItem,
  ParkingWithScore,
} from '../../domain/types/parking.types';

export interface ParkingRepository {
  findNearBy(
    coordinates: CoordinatesVO,
    options?: FindNearByOptions,
  ): Promise<Parking[]>;
  findNearByWithDetails(
    coordinates: CoordinatesVO,
    options?: FindNearByOptions,
  ): Promise<NearbyParkingItem[]>;
  findById(id: string): Promise<Parking | null>;
  create(parking: Parking): Promise<void>;
  /** The person's parkings, most recent first; `limit` keeps only the first ones (profile). */
  findByUserId(userId: string, limit?: number): Promise<ParkingWithScore[]>;
  deleteById(id: string): Promise<void>;
  /**
   * Inside a transaction: holds the parking row until the transaction ends, so concurrent
   * transactions that take the same lock run one after the other. Outside a transaction it
   * protects nothing (the lock is released at once).
   */
  lockForUpdate(id: string): Promise<void>;
  /** True if anyone other than `authorId` voted, commented or reported availability on it. */
  hasContributionsFromOthers(
    parkingId: string,
    authorId: string,
  ): Promise<boolean>;
}
