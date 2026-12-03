import { DrizzleSanctionRepository } from '../../src/infrastructure/orm/repositories/DrizzleSanction.repository';
import { sanctions } from '../../src/infrastructure/orm/drizzle/schema';
import { Sanction } from '../../src/domain/entities/Sanction';
import { ActorVO } from '../../src/domain/value-objects/Actor.vo';
import { RoleVO } from '../../src/domain/value-objects/Role.vo';
import {
  createTestDatabase,
  TestDatabase,
} from './support/database/create-test-database';
import { resetDatabase } from './support/database/reset-database';
import { TestDataFactory } from './support/factories/test-data.factory';

describe('DrizzleSanctionRepository (integration)', () => {
  let testDb: TestDatabase;
  let factory: TestDataFactory;
  let repository: DrizzleSanctionRepository;

  const muteOf = (userId: string, issuerId: string, id = 's-1') =>
    Sanction.mute({
      id,
      userId,
      issuer: ActorVO.create(issuerId, RoleVO.create('moderator')),
      duration: '24h',
      reason: 'Insultes',
      at: new Date(),
    });

  beforeAll(async () => {
    testDb = await createTestDatabase();
    factory = new TestDataFactory(testDb.drizzleService);
    repository = new DrizzleSanctionRepository(testDb.drizzleService);
  });

  afterEach(async () => {
    await resetDatabase(testDb.drizzleService);
  });

  afterAll(async () => {
    await testDb.stop();
  });

  it('stores a mute and reads it back with the issuer’s rank at that moment', async () => {
    const target = await factory.user().create();
    const moderator = await factory.user().create();

    await repository.insert(muteOf(target.id, moderator.id));

    const [read] = await repository.findNotLifted(target.id);
    expect(read).toMatchObject({
      id: 's-1',
      type: 'mute',
      reason: 'Insultes',
      issuedBy: moderator.id,
      issuedByRole: 'moderator',
    });
    expect(read.isActiveMute(new Date())).toBe(true);
  });

  it('lifts once (conditional write), then leaves it out of the not-lifted ones', async () => {
    const target = await factory.user().create();
    const moderator = await factory.user().create();
    await repository.insert(muteOf(target.id, moderator.id));

    expect(
      await repository.lift('s-1', moderator.id, 'recours accepté', new Date()),
    ).toBe(true);
    expect(await repository.lift('s-1', moderator.id, null, new Date())).toBe(
      false,
    );

    expect(await repository.findNotLifted(target.id)).toEqual([]);
    expect((await repository.findById('s-1'))?.liftReason).toBe(
      'recours accepté',
    );
  });

  it('gives the history with the pseudonyms of who issued and who lifted', async () => {
    const target = await factory.user().create();
    const moderator = await factory.user().withUsername('modo').create();
    const admin = await factory.user().withUsername('chef').create();
    await repository.insert(muteOf(target.id, moderator.id));
    await repository.lift('s-1', admin.id, null, new Date());

    const [item] = await repository.findHistory(target.id);

    expect(item).toMatchObject({
      issuerUsername: 'modo',
      lifterUsername: 'chef',
    });
  });

  it('refuses in the database a warning with an end, or an end before the start (CHECK)', async () => {
    const target = await factory.user().create();
    const insert = (type: 'warning' | 'mute', endsAt: Date) =>
      testDb.drizzleService.db.insert(sanctions).values({
        id: `bad-${type}`,
        userId: target.id,
        type,
        reason: 'x',
        startsAt: new Date(),
        endsAt,
        issuedByRole: 'moderator',
      });

    await expect(
      insert('warning', new Date(Date.now() + 60_000)),
    ).rejects.toThrow();
    await expect(
      insert('mute', new Date(Date.now() - 60_000)),
    ).rejects.toThrow();
  });

  it('makes a second transaction locking the same person wait for the first', async () => {
    const target = await factory.user().create();
    const events: string[] = [];
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    let locked!: () => void;
    const isLocked = new Promise<void>((resolve) => (locked = resolve));

    const first = testDb.drizzleService.runInTransaction(async () => {
      await repository.lockPerson(target.id);
      events.push('first locked');
      locked();
      await released;
      events.push('first ends');
    });
    await isLocked;
    const second = testDb.drizzleService.runInTransaction(async () => {
      await repository.lockPerson(target.id);
      events.push('second locked');
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    const whileFirstHolds = [...events];
    release();
    await Promise.all([first, second]);

    expect(whileFirstHolds).toEqual(['first locked']);
    expect(events).toEqual(['first locked', 'first ends', 'second locked']);
  });
});
