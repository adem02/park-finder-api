import { CoordinatesVO } from '../../src/domain/value-objects/Coordinates.vo';
import { DrizzleParkingRepository } from '../../src/infrastructure/orm/repositories/DrizzleParking.repository';
import { parkingPhotos } from '../../src/infrastructure/orm/drizzle/schema';
import {
  createTestDatabase,
  TestDatabase,
} from './support/database/create-test-database';
import { resetDatabase } from './support/database/reset-database';
import { TestDataFactory } from './support/factories/test-data.factory';

// Reims city center, matching ParkingBuilder's defaults.
const REIMS_CENTER = { lat: 49.2583, lng: 4.0317 };
// ~90km away — well outside any reasonable search radius.
const FAR_AWAY = { lat: 48.8566, lng: 2.3522 };

describe('DrizzleParkingRepository (integration)', () => {
  let testDb: TestDatabase;
  let factory: TestDataFactory;
  let repository: DrizzleParkingRepository;

  beforeAll(async () => {
    testDb = await createTestDatabase();
    factory = new TestDataFactory(testDb.drizzleService);
    repository = new DrizzleParkingRepository(testDb.drizzleService);
  });

  afterEach(async () => {
    await resetDatabase(testDb.drizzleService);
  });

  afterAll(async () => {
    await testDb.stop();
  });

  describe('findById', () => {
    it('returns the parking with its owner', async () => {
      const owner = await factory.user().withUsername('owner').create();
      const created = await factory
        .parking()
        .withName('Parking Cathédrale')
        .addedBy(owner.id)
        .create();

      const parking = await repository.findById(created.id);

      expect(parking).not.toBeNull();
      expect(parking?.name).toBe('Parking Cathédrale');
      expect(parking?.addedBy.id).toBe(owner.id);
    });

    it('returns null when the parking does not exist', async () => {
      const parking = await repository.findById('missing-id');

      expect(parking).toBeNull();
    });
  });

  describe('findNearBy', () => {
    it('returns only parkings within the search radius', async () => {
      const nearby = await factory
        .parking()
        .withCoordinates(REIMS_CENTER.lat, REIMS_CENTER.lng)
        .create();
      await factory
        .parking()
        .withCoordinates(FAR_AWAY.lat, FAR_AWAY.lng)
        .create();

      const results = await repository.findNearBy(
        CoordinatesVO.create(REIMS_CENTER.lat, REIMS_CENTER.lng),
        { radius: 5000 },
      );

      expect(results.map((parking) => parking.id)).toEqual([nearby.id]);
    });
  });

  describe('findNearByWithDetails (one query, filters before the limit)', () => {
    const north = (meters: number) => ({
      lat: REIMS_CENTER.lat + meters * 0.000009,
      lng: REIMS_CENTER.lng,
    });
    const at = (meters: number, spots: number) =>
      factory
        .parking()
        .withTotalSpots(spots)
        .withCoordinates(north(meters).lat, north(meters).lng)
        .create();
    const center = () =>
      CoordinatesVO.create(REIMS_CENTER.lat, REIMS_CENTER.lng);

    it('returns score, latest report and distance, nearest first', async () => {
      const near = await at(10, 5);
      const far = await at(200, 5);
      for (const type of ['UPVOTE', 'UPVOTE', 'DOWNVOTE'] as const) {
        await factory.vote().forParking(near.id).withType(type).create();
      }
      await factory
        .availabilityReport()
        .forParking(near.id)
        .withAvailableSpots(3)
        .reportedAt(new Date())
        .create();

      const items = await repository.findNearByWithDetails(center(), {
        radius: 1000,
      });

      expect(items.map((item) => item.parking.id)).toEqual([near.id, far.id]);
      expect(items[0]?.score.upvotes).toBe(2);
      expect(items[0]?.score.downvotes).toBe(1);
      expect(items[0]?.latestReport?.availableSpots).toBe(3);
      expect(items[0]?.distanceMeters).toBeGreaterThan(5);
      expect(items[1]?.latestReport).toBeNull();
    });

    it('applies minSpots before the limit: a bigger parking further away is still found', async () => {
      await at(10, 3);
      await at(20, 3);
      const big = await at(300, 30);

      const items = await repository.findNearByWithDetails(center(), {
        radius: 1000,
        limit: 2,
        minSpots: 10,
      });

      expect(items.map((item) => item.parking.id)).toEqual([big.id]);
    });

    it('applies the pricing filter before the limit: a totally free parking further away is still found', async () => {
      const partialNear = await factory
        .parking()
        .partiallyFree()
        .withCoordinates(north(10).lat, north(10).lng)
        .create();
      await factory
        .parking()
        .partiallyFree()
        .withCoordinates(north(20).lat, north(20).lng)
        .create();
      const freeFar = await at(300, 5);

      const free = await repository.findNearByWithDetails(center(), {
        radius: 1000,
        limit: 2,
        pricing: 'free',
      });
      const partial = await repository.findNearByWithDetails(center(), {
        radius: 1000,
        limit: 1,
        pricing: 'partial',
      });

      expect(free.map((item) => item.parking.id)).toEqual([freeFar.id]);
      expect(partial.map((item) => item.parking.id)).toEqual([partialNear.id]);
    });

    it('keeps only verified parkings (net score above 10) when asked', async () => {
      await at(10, 5);
      const verified = await at(50, 5);
      for (let i = 0; i < 11; i += 1) {
        await factory
          .vote()
          .forParking(verified.id)
          .withType('UPVOTE')
          .create();
      }

      const items = await repository.findNearByWithDetails(center(), {
        radius: 1000,
        verified: true,
      });

      expect(items.map((item) => item.parking.id)).toEqual([verified.id]);
    });

    it('keeps only parkings with free spots in a fresh report when asked', async () => {
      const fresh = await at(10, 5);
      const full = await at(20, 5);
      const old = await at(30, 5);
      await at(40, 5); // no report at all
      await factory
        .availabilityReport()
        .forParking(fresh.id)
        .withAvailableSpots(2)
        .reportedAt(new Date())
        .create();
      await factory
        .availabilityReport()
        .forParking(full.id)
        .withAvailableSpots(0)
        .reportedAt(new Date())
        .create();
      await factory
        .availabilityReport()
        .forParking(old.id)
        .withAvailableSpots(4)
        .reportedAt(new Date(Date.now() - 60 * 60_000))
        .create();

      const items = await repository.findNearByWithDetails(center(), {
        radius: 1000,
        available: true,
      });

      expect(items.map((item) => item.parking.id)).toEqual([fresh.id]);
    });
  });

  describe('findByUserId', () => {
    it('keeps only the most recent ones when a limit is given, with their score', async () => {
      const owner = await factory.user().create();
      await factory
        .parking()
        .addedBy(owner.id)
        .withCreatedAt(new Date(Date.now() - 86_400_000))
        .create();
      const newest = await factory.parking().addedBy(owner.id).create();
      await factory.vote().forParking(newest.id).withType('UPVOTE').create();

      const all = await repository.findByUserId(owner.id);
      const recent = await repository.findByUserId(owner.id, 1);

      expect(all).toHaveLength(2);
      expect(recent.map((item) => item.parking.id)).toEqual([newest.id]);
      expect(recent[0]?.votesCount).toBe(1);
      expect(recent[0]?.score.upvotes).toBe(1);
    });
  });

  describe('deleteById', () => {
    it('removes the parking', async () => {
      const created = await factory.parking().create();

      await repository.deleteById(created.id);

      const parking = await repository.findById(created.id);
      expect(parking).toBeNull();
    });
  });

  describe('lockForUpdate', () => {
    /** Opens a transaction that locks the parking and keeps it until `release()` is called. */
    const holdLock = async (parkingId: string, events: string[]) => {
      let release!: () => void;
      const released = new Promise<void>((resolve) => (release = resolve));
      let locked!: () => void;
      const isLocked = new Promise<void>((resolve) => (locked = resolve));

      const transaction = testDb.drizzleService.runInTransaction(async () => {
        await repository.lockForUpdate(parkingId);
        events.push('first locked');
        locked();
        await released;
        events.push('first ends');
      });
      await isLocked;
      return { release, transaction };
    };

    it('makes a second transaction wait until the first one ends', async () => {
      const parking = await factory.parking().create();
      const events: string[] = [];
      const first = await holdLock(parking.id, events);

      const second = testDb.drizzleService.runInTransaction(async () => {
        await repository.lockForUpdate(parking.id);
        events.push('second locked');
      });
      await new Promise((resolve) => setTimeout(resolve, 200));
      const whileFirstHolds = [...events];
      first.release();
      await Promise.all([first.transaction, second]);

      expect(whileFirstHolds).toEqual(['first locked']);
      expect(events).toEqual(['first locked', 'first ends', 'second locked']);
    });

    it('does not block inserts that only reference the parking (a vote)', async () => {
      const parking = await factory.parking().create();
      const first = await holdLock(parking.id, []);

      try {
        // Takes a KEY SHARE lock on the parking for its foreign key: compatible with NO KEY UPDATE.
        await factory.vote().forParking(parking.id).create();
      } finally {
        first.release();
        await first.transaction;
      }
    });
  });

  describe('hasContributionsFromOthers', () => {
    it('is false when only the author voted, commented or reported', async () => {
      const author = await factory.user().create();
      const parking = await factory.parking().addedBy(author.id).create();
      await factory.vote().forParking(parking.id).votedBy(author.id).create();
      await factory
        .comment()
        .forParking(parking.id)
        .writtenBy(author.id)
        .create();
      await factory
        .availabilityReport()
        .forParking(parking.id)
        .reportedBy(author.id)
        .create();

      expect(
        await repository.hasContributionsFromOthers(parking.id, author.id),
      ).toBe(false);
    });

    it('is true as soon as someone else voted', async () => {
      const author = await factory.user().create();
      const other = await factory.user().withUsername('other').create();
      const parking = await factory.parking().addedBy(author.id).create();
      await factory.vote().forParking(parking.id).votedBy(other.id).create();

      expect(
        await repository.hasContributionsFromOthers(parking.id, author.id),
      ).toBe(true);
    });

    it('is true as soon as someone else posted a photo', async () => {
      const author = await factory.user().create();
      const other = await factory.user().withUsername('other').create();
      const parking = await factory.parking().addedBy(author.id).create();
      await testDb.drizzleService.db.insert(parkingPhotos).values({
        id: 'photo-1',
        parkingId: parking.id,
        url: 'https://cdn/photo.jpg',
        addedById: other.id,
      });

      expect(
        await repository.hasContributionsFromOthers(parking.id, author.id),
      ).toBe(true);
    });

    it('is true as soon as someone else commented or reported', async () => {
      const author = await factory.user().create();
      const other = await factory.user().withUsername('other').create();
      const commented = await factory.parking().addedBy(author.id).create();
      const reported = await factory
        .parking()
        .addedBy(author.id)
        .withCoordinates(49.3, 4.1)
        .create();
      await factory
        .comment()
        .forParking(commented.id)
        .writtenBy(other.id)
        .create();
      await factory
        .availabilityReport()
        .forParking(reported.id)
        .reportedBy(other.id)
        .create();

      expect(
        await repository.hasContributionsFromOthers(commented.id, author.id),
      ).toBe(true);
      expect(
        await repository.hasContributionsFromOthers(reported.id, author.id),
      ).toBe(true);
    });
  });
});
