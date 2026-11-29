import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { BADGE_CATALOG } from '../../src/domain/constants/badge.constants';
import { badges } from '../../src/infrastructure/orm/drizzle/schema';
import { DrizzleBadgeRepository } from '../../src/infrastructure/orm/repositories/DrizzleBadge.repository';
import { DrizzleUserRepository } from '../../src/infrastructure/orm/repositories/DrizzleUser.repository';
import { DrizzleParkingRepository } from '../../src/infrastructure/orm/repositories/DrizzleParking.repository';
import { CheckBadgesUseCase } from '../../src/application/badge/CheckBadges.use-case';
import {
  createTestDatabase,
  TestDatabase,
} from './support/database/create-test-database';
import { resetDatabase } from './support/database/reset-database';
import { TestDataFactory } from './support/factories/test-data.factory';

const MIGRATION = join(
  __dirname,
  '..',
  '..',
  'drizzle',
  'migrations',
  '0005_seed_badge_catalog.sql',
);

/**
 * Test resets empty every table, including the rows migration 0005 inserted. So each test runs
 * the migration's own SQL again: what is checked is exactly what runs in production.
 */
describe('Badge catalog migration (integration)', () => {
  let testDb: TestDatabase;
  let factory: TestDataFactory;

  const applyMigration = () =>
    testDb.drizzleService.db.execute(sql.raw(readFileSync(MIGRATION, 'utf8')));

  beforeAll(async () => {
    testDb = await createTestDatabase();
    factory = new TestDataFactory(testDb.drizzleService);
  });

  afterEach(async () => {
    await resetDatabase(testDb.drizzleService);
  });

  afterAll(async () => {
    await testDb.stop();
  });

  it('inserts the initial catalog defined in the code', async () => {
    await applyMigration();

    const rows = await testDb.drizzleService.db.select().from(badges);
    const expected = Object.values(BADGE_CATALOG).map((entry) => ({
      id: entry.id,
      name: entry.name,
      description: entry.description,
      iconUrl: '',
      criteriaType: entry.criteria,
      criteriaThreshold: entry.threshold,
    }));
    expect(rows).toEqual(expect.arrayContaining(expected));
    expect(rows).toHaveLength(expected.length);
  });

  it('never overwrites a badge that already exists (the table is the source of truth)', async () => {
    await applyMigration();
    await testDb.drizzleService.db.execute(
      sql`UPDATE ${badges} SET "criteriaThreshold" = 20 WHERE "name" = 'Explorer'`,
    );

    await applyMigration();

    const [explorer] = await testDb.drizzleService.db
      .select()
      .from(badges)
      .where(sql`${badges.name} = 'Explorer'`);
    expect(explorer.criteriaThreshold).toBe(20);
  });

  it('can run twice without failing or duplicating', async () => {
    await applyMigration();
    await applyMigration();

    expect(await testDb.drizzleService.db.select().from(badges)).toHaveLength(
      Object.keys(BADGE_CATALOG).length,
    );
  });

  it('awards Explorer to a user with 10 parkings once the catalog exists (the bug it fixes)', async () => {
    await applyMigration();
    const user = await factory.user().create();
    for (let i = 0; i < 10; i += 1) {
      await factory
        .parking()
        .addedBy(user.id)
        .withCoordinates(49.25 + i * 0.01, 4.03)
        .create();
    }
    const checkBadges = new CheckBadgesUseCase(
      new DrizzleBadgeRepository(testDb.drizzleService),
      new DrizzleUserRepository(testDb.drizzleService),
      new DrizzleParkingRepository(testDb.drizzleService),
    );

    const { awardedBadges } = await checkBadges.execute({ userId: user.id });

    expect(awardedBadges.map((badge) => badge.name)).toEqual(['Explorer']);
  });
});
