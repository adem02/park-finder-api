import { DrizzleUserRoleRepository } from '../../src/infrastructure/orm/repositories/DrizzleUserRole.repository';
import { userRoles } from '../../src/infrastructure/orm/drizzle/schema';
import { sql } from 'drizzle-orm';
import {
  createTestDatabase,
  TestDatabase,
} from './support/database/create-test-database';
import { resetDatabase } from './support/database/reset-database';
import { TestDataFactory } from './support/factories/test-data.factory';

describe('DrizzleUserRoleRepository (integration)', () => {
  let testDb: TestDatabase;
  let factory: TestDataFactory;
  let repository: DrizzleUserRoleRepository;

  beforeAll(async () => {
    testDb = await createTestDatabase();
    factory = new TestDataFactory(testDb.drizzleService);
    repository = new DrizzleUserRoleRepository(testDb.drizzleService);
  });

  afterEach(async () => {
    await resetDatabase(testDb.drizzleService);
  });

  afterAll(async () => {
    await testDb.stop();
  });

  it('gives a plain user to someone with no role row', async () => {
    const user = await factory.user().create();

    const role = await repository.findRoleOf(user.id);

    expect(role.name).toBe('user');
  });

  it('gives a plain user to an unknown id', async () => {
    expect((await repository.findRoleOf('nobody')).name).toBe('user');
  });

  it.each(['moderator', 'admin', 'super_admin'] as const)(
    'reads a stored %s',
    async (stored) => {
      const { userId } = await factory.userRole().withRole(stored).create();

      expect((await repository.findRoleOf(userId)).name).toBe(stored);
    },
  );

  it('refuses, in the database, a super-admin not granted by the GitHub workflow', async () => {
    const user = await factory.user().create();

    await expect(
      factory
        .userRole()
        .forUser(user.id)
        .withRole('super_admin')
        .grantedByWhom('some-admin-id')
        .create(),
    ).rejects.toThrow();
    expect((await repository.findRoleOf(user.id)).name).toBe('user');
  });

  it('accepts a super-admin granted by the GitHub workflow', async () => {
    const { userId } = await factory
      .userRole()
      .withRole('super_admin')
      .grantedByWhom('github:adem02')
      .create();

    expect((await repository.findRoleOf(userId)).name).toBe('super_admin');
  });

  it('keeps one role per user: a second row for the same user is refused', async () => {
    const { userId } = await factory.userRole().withRole('moderator').create();

    await expect(
      factory.userRole().forUser(userId).withRole('admin').create(),
    ).rejects.toThrow();
    expect((await repository.findRoleOf(userId)).name).toBe('moderator');
  });

  it('refuses a role the database does not know', async () => {
    const user = await factory.user().create();

    await expect(
      testDb.drizzleService.db.execute(
        sql`INSERT INTO ${userRoles} ("userId", "role", "grantedBy") VALUES (${user.id}, 'god', 'test')`,
      ),
    ).rejects.toThrow();
  });
  describe('replace (a moderator promoted to admin)', () => {
    it('replaces the role when the user still has the expected one', async () => {
      const { userId } = await factory
        .userRole()
        .withRole('moderator')
        .create();

      expect(
        await repository.replace(userId, 'moderator', 'admin', 'boss-1'),
      ).toBe(true);

      const [row] = await testDb.drizzleService.db.select().from(userRoles);
      expect(row).toMatchObject({ userId, role: 'admin', grantedBy: 'boss-1' });
    });

    it('changes nothing when the role is no longer the expected one', async () => {
      const { userId } = await factory
        .userRole()
        .withRole('super_admin')
        .create();

      expect(
        await repository.replace(userId, 'moderator', 'admin', 'boss-1'),
      ).toBe(false);
      expect((await repository.findRoleOf(userId)).name).toBe('super_admin');
    });

    it('changes nothing for a user with no role', async () => {
      const user = await factory.user().create();

      expect(
        await repository.replace(user.id, 'moderator', 'admin', 'boss-1'),
      ).toBe(false);
      expect((await repository.findRoleOf(user.id)).name).toBe('user');
    });
  });
});
