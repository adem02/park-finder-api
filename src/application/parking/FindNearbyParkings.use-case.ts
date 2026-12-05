import { Inject, Injectable } from '@nestjs/common';
import { PARKING_REPOSITORY } from '../../common/constants/injection-tokens.constants';
import type { ParkingRepository } from '../gateway';
import { CoordinatesVO } from '../../domain/value-objects/Coordinates.vo';
import { NearbyParkLimitByRadius } from '../../domain/constants/parking.constants';
import {
  NearbyParkingItem,
  ParkingPricing,
  ParkingRadius,
  ParkingSort,
} from '../../domain/types/parking.types';

export interface FindNearbyParkingsRequest {
  radius: ParkingRadius;
  coordinates: {
    latitude: number;
    longitude: number;
  };
  minSpots?: number;
  availableOnly?: boolean;
  verifiedOnly?: boolean;
  /** Totally free (`free`) or partially free (`partial`) only; absent: both. */
  pricing?: ParkingPricing;
  sort?: ParkingSort;
}

export interface FindNearbyParkingsResponse {
  items: NearbyParkingItem[];
}

@Injectable()
export class FindNearbyParkingsUseCase {
  constructor(
    @Inject(PARKING_REPOSITORY)
    private readonly parkingRepository: ParkingRepository,
  ) {}

  async execute(
    request: FindNearbyParkingsRequest,
  ): Promise<FindNearbyParkingsResponse> {
    const {
      coordinates,
      radius,
      minSpots,
      availableOnly,
      verifiedOnly,
      pricing,
      sort = 'distance',
    } = request;

    const userLocation = CoordinatesVO.create(
      coordinates.latitude,
      coordinates.longitude,
    );

    // Filters applied by the database before the limit (audit Slow 4G, lot 3): a filtered search
    // finds every match within the radius, not only among the N nearest parkings.
    const items = await this.parkingRepository.findNearByWithDetails(
      userLocation,
      {
        radius,
        limit: NearbyParkLimitByRadius(radius),
        minSpots,
        available: availableOnly,
        verified: verifiedOnly,
        pricing,
      },
    );

    const sorted = this.sortItems(items, sort);

    return { items: sorted };
  }

  private sortItems(
    items: NearbyParkingItem[],
    sort: ParkingSort,
  ): NearbyParkingItem[] {
    if (sort === 'distance') {
      return [...items].sort((a, b) => a.distanceMeters - b.distanceMeters);
    }
    if (sort === 'recent') {
      return [...items].sort(
        (a, b) => b.parking.createdAt.getTime() - a.parking.createdAt.getTime(),
      );
    }
    return [...items].sort((a, b) => b.score.netScore - a.score.netScore);
  }
}
