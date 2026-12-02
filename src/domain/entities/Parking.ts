import { DUPLICATE_PARKING_RADIUS_METERS } from '../constants/coordinates.constants';
import {
  PARKING_NAME_MIN_LENGTH,
  PARKING_TOTAL_SPOTS_MIN,
  PARKING_NAME_MAX_LENGTH,
  PARKING_TOTAL_SPOTS_MAX,
  PARKING_MAX_PHOTOS,
  DEFAULT_PARKING_KIND,
} from '../constants/parking.constants';
import type { ParkingKind } from '../types/parking.types';
import { FreeConditionsVO } from '../value-objects/FreeConditions.vo';
import { CoordinatesVO } from '../value-objects/Coordinates.vo';
import { User } from './User';
import { ModerationDecisionVO } from '../value-objects/ModerationDecision.vo';
import { InvalidParkingNameLengthException } from '../exceptions/InvalidParkingNameLength.exception';
import { InvalidParkingTotalSpotsException } from '../exceptions/InvalidParkingTotalSpots.exception';
import { ParkingPhotosMaxLengthExceededException } from '../exceptions/ParkingPhotosMaxLengthExceeded.exception';

interface ParkingParams {
  id: string;
  name: string;
  totalSpots: number;
  photos: ReadonlyArray<string>;
  coordinates: CoordinatesVO;
  addedBy: User;
  createdAt: Date;
  updatedAt?: Date;
  /** The decision marking it "à vérifier"; absent when not. */
  verification?: ModerationDecisionVO | null;
  /** Car park or street spaces; `parking` when not given (rows read without it). */
  kind?: ParkingKind;
  /** Totally or partially free; totally free when not given. */
  freeConditions?: FreeConditionsVO;
}

export class Parking {
  private constructor(
    readonly id: string,
    readonly name: string,
    readonly totalSpots: number,
    readonly photos: ReadonlyArray<string>,
    readonly coordinates: CoordinatesVO,
    readonly addedBy: User,
    readonly createdAt: Date,
    readonly updatedAt?: Date,
    readonly verification: ModerationDecisionVO | null = null,
    readonly kind: ParkingKind = DEFAULT_PARKING_KIND,
    readonly freeConditions: FreeConditionsVO = FreeConditionsVO.free(),
  ) {}

  /** Marked "à vérifier" by the team: still shown everywhere, with the reason (PR 7b). */
  isToVerify(): boolean {
    return this.verification !== null;
  }

  static create(params: ParkingParams) {
    if (
      params.name.length < PARKING_NAME_MIN_LENGTH ||
      params.name.length > PARKING_NAME_MAX_LENGTH
    ) {
      throw new InvalidParkingNameLengthException(
        'Parking name length must be between 3 to 100 characters long.',
      );
    }

    if (
      params.totalSpots < PARKING_TOTAL_SPOTS_MIN ||
      params.totalSpots > PARKING_TOTAL_SPOTS_MAX
    ) {
      throw new InvalidParkingTotalSpotsException(
        'Total spots number must be between 1 and 1000.',
      );
    }

    return new Parking(
      params.id,
      params.name,
      params.totalSpots,
      [],
      params.coordinates,
      params.addedBy,
      params.createdAt,
      params.updatedAt,
      null,
      params.kind ?? DEFAULT_PARKING_KIND,
      params.freeConditions ?? FreeConditionsVO.free(),
    );
  }

  static reconstitute(params: ParkingParams) {
    return new Parking(
      params.id,
      params.name,
      params.totalSpots,
      params.photos,
      params.coordinates,
      params.addedBy,
      params.createdAt,
      params.updatedAt,
      params.verification ?? null,
      params.kind ?? DEFAULT_PARKING_KIND,
      params.freeConditions ?? FreeConditionsVO.free(),
    );
  }

  static placeholder(id: string, user: User) {
    return new Parking(
      id,
      '',
      0,
      [],
      CoordinatesVO.create(0, 0),
      user,
      new Date(),
    );
  }

  /**
   * Returns true if the given coordinates are within 50 meters of this parking.
   * Used to detect duplicate parkings.
   */
  isNearTo(other: CoordinatesVO): boolean {
    return this.coordinates.distanceTo(other) < DUPLICATE_PARKING_RADIUS_METERS;
  }

  addPhotos(photos: ReadonlyArray<string>) {
    if (photos.length > PARKING_MAX_PHOTOS) {
      throw new ParkingPhotosMaxLengthExceededException(
        'A parking can have a maximum of 3 photos.',
      );
    }
    return new Parking(
      this.id,
      this.name,
      this.totalSpots,
      photos,
      this.coordinates,
      this.addedBy,
      this.createdAt,
      this.updatedAt,
      this.verification,
      this.kind,
      this.freeConditions,
    );
  }
}
