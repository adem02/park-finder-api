import { Inject, Injectable } from '@nestjs/common';
import { EnsureNotMutedUseCase } from '../sanction/EnsureNotMuted.use-case';
import {
  PARKING_REPOSITORY,
  STORAGE_SERVICE,
  USER_REPOSITORY,
} from '../../common/constants/injection-tokens.constants';
import type {
  UserRepository,
  StorageService,
  ParkingRepository,
} from '../gateway';
import { Parking } from '../../domain/entities/Parking';
import { CoordinatesVO } from '../../domain/value-objects/Coordinates.vo';
import { UuidGenerator } from '../../common/utils/UuidGenerator';
import {
  DEFAULT_PARKING_KIND,
  DUPLICATE_RADIUS_BY_KIND,
} from '../../domain/constants/parking.constants';
import type { ParkingKind } from '../../domain/types/parking.types';
import {
  FreeConditionsVO,
  type FreeConditionsParams,
} from '../../domain/value-objects/FreeConditions.vo';
import { ParkingAlreadyExistsException } from '../../domain/exceptions/ParkingAlreadyExists.exception';
import { ResourceNotFoundException } from '../../domain/exceptions/ResourceNotFound.exception';
import { ParkingPhoto } from '../types/parking.types';
import { AwardPointsUseCase } from '../points/AwardPoints.use-case';

export interface AddNewParkingUseCaseRequest extends FreeConditionsParams {
  userId: string;
  name: string;
  totalSpots: number;
  /** Car park or street spaces; `parking` when not given (older clients). */
  kind?: ParkingKind;
  photos: ReadonlyArray<ParkingPhoto>;
  coordinates: {
    latitude: number;
    longitude: number;
  };
}

export interface AddNewParkingUseCaseResponse {
  id: string;
}

@Injectable()
export class AddNewParkingUseCase {
  constructor(
    @Inject(PARKING_REPOSITORY)
    private readonly parkingRepository: ParkingRepository,
    @Inject(STORAGE_SERVICE)
    private readonly storageService: StorageService,
    @Inject(USER_REPOSITORY)
    private readonly userRepository: UserRepository,
    private readonly awardPointsUseCase: AwardPointsUseCase,
    private readonly ensureNotMuted: EnsureNotMutedUseCase,
  ) {}

  async execute(
    request: AddNewParkingUseCaseRequest,
  ): Promise<AddNewParkingUseCaseResponse> {
    // With photos, a muted person is refused as a whole (decided 2026-11-28): no parking added
    // without its photos. Without photos, a mute does not block adding a parking.
    if (request.photos.length > 0) {
      await this.ensureNotMuted.execute(request.userId);
    }

    // Checked before anything is uploaded: a bad condition costs no photo upload.
    const freeConditions = FreeConditionsVO.create({
      pricing: request.pricing,
      freeFirstMinutes: request.freeFirstMinutes,
      maxStayMinutes: request.maxStayMinutes,
      discRequired: request.discRequired,
      freeWindows: request.freeWindows,
    });

    const coordinates = CoordinatesVO.create(
      request.coordinates.latitude,
      request.coordinates.longitude,
    );

    const kind = request.kind ?? DEFAULT_PARKING_KIND;
    const [nearByParkings, user] = await Promise.all([
      this.parkingRepository.findNearBy(coordinates, {
        radius: DUPLICATE_RADIUS_BY_KIND[kind],
        limit: 1,
      }),
      this.userRepository.findById(request.userId),
    ]);

    if (!user) {
      throw new ResourceNotFoundException(
        `User with ID ${request.userId} not found.`,
      );
    }

    if (nearByParkings.length > 0) {
      throw new ParkingAlreadyExistsException();
    }

    const photoUrls = await this.storageService.uploadMany(request.photos);

    try {
      // Un parking naît sans photo : addPhotos() les rattache et vérifie la limite de 3.
      const newParking = Parking.create({
        id: UuidGenerator.Generate(),
        name: request.name,
        totalSpots: request.totalSpots,
        kind,
        freeConditions,
        photos: [],
        coordinates: coordinates,
        addedBy: user,
        createdAt: new Date(),
      }).addPhotos(photoUrls);

      await this.parkingRepository.create(newParking);

      await this.awardPointsUseCase.execute({
        userId: user.id,
        action: 'PARKING_ADDED',
      });

      return { id: newParking.id };
    } catch (error) {
      await this.storageService.deleteMany(photoUrls);
      throw error;
    }
  }
}
