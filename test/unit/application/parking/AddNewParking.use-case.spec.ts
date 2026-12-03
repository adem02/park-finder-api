import { AddNewParkingUseCase } from '../../../../src/application/parking/AddNewParking.use-case';
import { AwardPointsUseCase } from '../../../../src/application/points/AwardPoints.use-case';
import { ParkingAlreadyExistsException } from '../../../../src/domain/exceptions/ParkingAlreadyExists.exception';
import { ResourceNotFoundException } from '../../../../src/domain/exceptions/ResourceNotFound.exception';
import { User } from '../../../../src/domain/entities/User';
import { Parking } from '../../../../src/domain/entities/Parking';
import { PointsBalanceVO } from '../../../../src/domain/value-objects/PointsBalance.vo';
import { CoordinatesVO } from '../../../../src/domain/value-objects/Coordinates.vo';
import type { UserRepository } from '../../../../src/application/gateway/User.repository';
import type { ParkingRepository } from '../../../../src/application/gateway/Parking.repository';
import { EnsureNotMutedUseCase } from '../../../../src/application/sanction/EnsureNotMuted.use-case';
import { MutedException } from '../../../../src/domain/exceptions/Muted.exception';
import { InvalidFreeConditionsException } from '../../../../src/domain/exceptions/InvalidFreeConditions.exception';
import type { StorageService } from '../../../../src/application/gateway/Storage.service';

const makeUser = () =>
  User.reconstitute({
    id: 'user-1',
    username: 'johndoe',
    email: 'john@example.com',
    pointsBalance: PointsBalanceVO.create(0),
    createdAt: new Date(),
  });

const makeParking = () =>
  Parking.reconstitute({
    id: 'parking-1',
    name: 'Parking Centrale',
    totalSpots: 50,
    photos: ['https://example.com/photo.jpg'],
    coordinates: CoordinatesVO.reconstruct(9.537, -13.6773),
    addedBy: makeUser(),
    createdAt: new Date(),
  });

const makeParkingRepository = (
  overrides: Partial<jest.Mocked<ParkingRepository>> = {},
): jest.Mocked<ParkingRepository> => ({
  findNearBy: jest.fn().mockResolvedValue([]),
  findNearByWithDetails: jest.fn().mockResolvedValue([]),
  findById: jest.fn().mockResolvedValue(null),
  create: jest.fn().mockResolvedValue(undefined),
  findByUserId: jest.fn(),
  deleteById: jest.fn(),
  hasContributionsFromOthers: jest.fn(),
  lockForUpdate: jest.fn(),
  ...overrides,
});

const makeStorageService = (
  overrides: Partial<jest.Mocked<StorageService>> = {},
): jest.Mocked<StorageService> => ({
  uploadMany: jest.fn().mockResolvedValue(['https://example.com/photo.jpg']),
  deleteMany: jest.fn().mockResolvedValue(undefined),
  ...overrides,
});

const makeUserRepository = (
  overrides: Partial<jest.Mocked<UserRepository>> = {},
): jest.Mocked<UserRepository> => ({
  findById: jest.fn().mockResolvedValue(makeUser()),
  findByEmail: jest.fn(),
  findByUsername: jest.fn(),
  create: jest.fn(),
  updateProfile: jest.fn(),
  deleteById: jest.fn(),
  anonymize: jest.fn(),
  updatePointsById: jest.fn(),
  withdrawPointsById: jest.fn(),
  findStatsByUserId: jest.fn(),
  ...overrides,
});

const makeUseCase = (
  overrides: {
    parkingRepository?: Partial<jest.Mocked<ParkingRepository>>;
    storageService?: Partial<jest.Mocked<StorageService>>;
    userRepository?: Partial<jest.Mocked<UserRepository>>;
  } = {},
) => {
  const parkingRepository = makeParkingRepository(overrides.parkingRepository);
  const storageService = makeStorageService(overrides.storageService);
  const userRepository = makeUserRepository(overrides.userRepository);
  const awardPointsUseCase = {
    execute: jest.fn().mockResolvedValue(undefined),
  } as unknown as jest.Mocked<AwardPointsUseCase>;

  const ensureNotMuted = {
    execute: jest.fn().mockResolvedValue(undefined),
  } as unknown as jest.Mocked<EnsureNotMutedUseCase>;
  const useCase = new AddNewParkingUseCase(
    parkingRepository,
    storageService,
    userRepository,
    awardPointsUseCase,
    ensureNotMuted,
  );

  return {
    ensureNotMuted,
    useCase,
    parkingRepository,
    storageService,
    userRepository,
    awardPointsUseCase,
  };
};

const validRequest = {
  userId: 'user-1',
  name: 'Parking Centrale',
  totalSpots: 50,
  photos: [],
  coordinates: { latitude: 9.537, longitude: -13.6773 },
};

describe('AddNewParkingUseCase', () => {
  describe('execute', () => {
    describe('free conditions', () => {
      it('creates a totally free spot by default', async () => {
        const { useCase, parkingRepository } = makeUseCase();

        await useCase.execute(validRequest);

        expect(
          parkingRepository.create.mock.calls[0][0].freeConditions.pricing,
        ).toBe('free');
      });

      it('keeps the conditions of a partially free spot', async () => {
        const { useCase, parkingRepository } = makeUseCase();

        await useCase.execute({
          ...validRequest,
          pricing: 'partial',
          freeFirstMinutes: 30,
          freeWindows: [{ days: ['su'], from: '00:00', to: '23:59' }],
        });

        expect(
          parkingRepository.create.mock.calls[0][0].freeConditions,
        ).toMatchObject({
          pricing: 'partial',
          freeFirstMinutes: 30,
          freeWindows: [{ days: ['su'], from: '00:00', to: '23:59' }],
        });
      });

      it('refuses bad conditions before uploading any photo', async () => {
        const { useCase, storageService, parkingRepository } = makeUseCase();

        await expect(
          useCase.execute({ ...validRequest, pricing: 'partial' }),
        ).rejects.toThrow(InvalidFreeConditionsException);
        expect(storageService.uploadMany).not.toHaveBeenCalled();
        expect(parkingRepository.create).not.toHaveBeenCalled();
      });
    });

    describe('kind (parking or street spaces)', () => {
      it('creates a car park by default, and checks duplicates within 50 m', async () => {
        const { useCase, parkingRepository } = makeUseCase();

        await useCase.execute(validRequest);

        expect(parkingRepository.findNearBy).toHaveBeenCalledWith(
          expect.anything(),
          { radius: 50, limit: 1 },
        );
        expect(parkingRepository.create.mock.calls[0][0].kind).toBe('parking');
      });

      it('creates street spaces, refused only within 15 m of another spot', async () => {
        const { useCase, parkingRepository } = makeUseCase();

        await useCase.execute({ ...validRequest, kind: 'street' });

        expect(parkingRepository.findNearBy).toHaveBeenCalledWith(
          expect.anything(),
          { radius: 15, limit: 1 },
        );
        expect(parkingRepository.create.mock.calls[0][0].kind).toBe('street');
      });

      it('keeps the kind when photos are attached', async () => {
        const { useCase, parkingRepository } = makeUseCase();

        await useCase.execute({
          ...validRequest,
          kind: 'street',
          photos: [
            {
              buffer: Buffer.from('x'),
              mimetype: 'image/jpeg',
              originalname: 'a.jpg',
              size: 1,
            },
          ],
        });

        const created = parkingRepository.create.mock.calls[0][0];
        expect(created.kind).toBe('street');
        expect(created.photos).toHaveLength(1);
      });
    });

    it('should refuse a muted person adding a parking with photos, as a whole', async () => {
      const { useCase, ensureNotMuted, parkingRepository, storageService } =
        makeUseCase();
      ensureNotMuted.execute.mockRejectedValue(
        new MutedException('Insultes', null, 's-1'),
      );

      await expect(
        useCase.execute({ ...validRequest, photos: [{} as never] }),
      ).rejects.toThrow(MutedException);
      expect(storageService.uploadMany).not.toHaveBeenCalled();
      expect(parkingRepository.create).not.toHaveBeenCalled();
    });

    it('should not check the mute for a parking without photos', async () => {
      const { useCase, ensureNotMuted } = makeUseCase();

      await useCase.execute(validRequest);

      expect(ensureNotMuted.execute).not.toHaveBeenCalled();
    });

    it('should upload photos, create a parking and return its id', async () => {
      const { useCase, parkingRepository, storageService } = makeUseCase();

      const result = await useCase.execute(validRequest);

      expect(storageService.uploadMany).toHaveBeenCalledWith(
        validRequest.photos,
      );
      expect(parkingRepository.create).toHaveBeenCalledTimes(1);
      expect(result.id).toBeDefined();
    });

    it('should save the uploaded photo URLs with the parking', async () => {
      const { useCase, parkingRepository } = makeUseCase();

      await useCase.execute(validRequest);

      const [saved] = (parkingRepository.create as jest.Mock).mock.calls[0] as [
        Parking,
      ];
      expect(saved.photos).toEqual(['https://example.com/photo.jpg']);
    });

    it('should check for nearby parkings with radius 50m and limit 1', async () => {
      const { useCase, parkingRepository } = makeUseCase();

      await useCase.execute(validRequest);

      expect(parkingRepository.findNearBy).toHaveBeenCalledWith(
        expect.any(CoordinatesVO),
        { radius: 50, limit: 1 },
      );
    });

    it('should run findNearBy and findById in parallel', async () => {
      const callOrder: string[] = [];

      const { useCase } = makeUseCase({
        parkingRepository: {
          findNearBy: jest.fn().mockImplementation(() => {
            callOrder.push('findNearBy');
            return [];
          }),
        },
        userRepository: {
          findById: jest.fn().mockImplementation(() => {
            callOrder.push('findById');
            return makeUser();
          }),
        },
      });

      await useCase.execute(validRequest);

      expect(callOrder).toContain('findNearBy');
      expect(callOrder).toContain('findById');
    });

    it('should throw ResourceNotFoundException when user is not found', async () => {
      const { useCase } = makeUseCase({
        userRepository: { findById: jest.fn().mockResolvedValue(null) },
      });

      await expect(useCase.execute(validRequest)).rejects.toThrow(
        ResourceNotFoundException,
      );
    });

    it('should throw ParkingAlreadyExistsException (409) when a parking already exists within 50 m', async () => {
      const { useCase, parkingRepository } = makeUseCase({
        parkingRepository: {
          findNearBy: jest.fn().mockResolvedValue([makeParking()]),
        },
      });

      const error = await useCase
        .execute(validRequest)
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ParkingAlreadyExistsException);
      expect((error as ParkingAlreadyExistsException).statusCode).toBe(409);
      expect(parkingRepository.findNearBy).toHaveBeenCalledWith(
        expect.anything(),
        { radius: 50, limit: 1 },
      );
    });

    it('should not upload photos if user is not found', async () => {
      const { useCase, storageService } = makeUseCase({
        userRepository: { findById: jest.fn().mockResolvedValue(null) },
      });

      await expect(useCase.execute(validRequest)).rejects.toThrow();
      expect(storageService.uploadMany).not.toHaveBeenCalled();
    });

    it('should not upload photos if a nearby parking already exists', async () => {
      const { useCase, storageService } = makeUseCase({
        parkingRepository: {
          findNearBy: jest.fn().mockResolvedValue([makeParking()]),
        },
      });

      await expect(useCase.execute(validRequest)).rejects.toThrow();
      expect(storageService.uploadMany).not.toHaveBeenCalled();
    });

    it('should delete uploaded photos and rethrow if parking creation fails', async () => {
      const uploadedUrls = ['https://example.com/photo.jpg'];
      const dbError = new Error('DB error');

      const { useCase, storageService } = makeUseCase({
        storageService: {
          uploadMany: jest.fn().mockResolvedValue(uploadedUrls),
        },
        parkingRepository: {
          create: jest.fn().mockRejectedValue(dbError),
        },
      });

      await expect(useCase.execute(validRequest)).rejects.toThrow(dbError);
      expect(storageService.deleteMany).toHaveBeenCalledWith(uploadedUrls);
    });

    it('should not delete photos if parking creation succeeds', async () => {
      const { useCase, storageService } = makeUseCase();

      await useCase.execute(validRequest);

      expect(storageService.deleteMany).not.toHaveBeenCalled();
    });

    it('should award PARKING_ADDED points to the user', async () => {
      const { useCase, awardPointsUseCase } = makeUseCase();

      await useCase.execute(validRequest);

      expect(awardPointsUseCase.execute).toHaveBeenCalledWith({
        userId: validRequest.userId,
        action: 'PARKING_ADDED',
      });
    });

    it('should not award points if parking creation fails', async () => {
      const { useCase, awardPointsUseCase } = makeUseCase({
        parkingRepository: {
          create: jest.fn().mockRejectedValue(new Error('DB error')),
        },
      });

      await expect(useCase.execute(validRequest)).rejects.toThrow('DB error');
      expect(awardPointsUseCase.execute).not.toHaveBeenCalled();
    });
  });
});
