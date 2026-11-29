import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { SYSTEM_USER } from '../../src/domain/constants/user.constants';
import {
  userCredentials,
  users,
} from '../../src/infrastructure/orm/drizzle/schema';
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
  '0007_seed_system_account.sql',
);

/** The test reset replays this migration too: each test starts with the account in place. */
describe('System account migration (integration)', () => {
  let testDb: TestDatabase;
  let factory: TestDataFactory;

  const applyMigration = () =>
    testDb.drizzleService.db.execute(sql.raw(readFileSync(MIGRATION, 'utf8')));
  const systemRows = () =>
    testDb.drizzleService.db
      .select()
      .from(users)
      .where(eq(users.id, SYSTEM_USER.id));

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

  it('creates the PlaceGratos account, without email, points nor credentials', async () => {
    const [system] = await systemRows();

    expect(system).toMatchObject({
      username: 'PlaceGratos',
      email: null,
      points: 0,
    });
    expect(
      await testDb.drizzleService.db
        .select()
        .from(userCredentials)
        .where(eq(userCredentials.userId, SYSTEM_USER.id)),
    ).toEqual([]);
  });

  it('can run again: an existing account is left as it is (production already has it)', async () => {
    await applyMigration();

    expect(await systemRows()).toHaveLength(1);
  });

  it('fails loudly when a real account already holds the username', async () => {
    await testDb.drizzleService.db
      .delete(users)
      .where(eq(users.id, SYSTEM_USER.id));
    await factory.user().withUsername('PlaceGratos').create();

    await expect(applyMigration()).rejects.toThrow();
  });
});
