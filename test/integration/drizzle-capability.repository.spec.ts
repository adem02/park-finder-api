import { eq } from 'drizzle-orm';
import { DrizzleCapabilityRepository } from '../../src/infrastructure/orm/repositories/DrizzleCapability.repository';
import {
  adminCapabilities,
  userRoles,
} from '../../src/infrastructure/orm/drizzle/schema';
import {
  createTestDatabase,
  TestDatabase,
} from './support/database/create-test-database';
import { resetDatabase } from './support/database/reset-database';
import { TestDataFactory } from './support/factories/test-data.factory';

describe('DrizzleCapabilityRepository (integration)', () => {
  let testDb: TestDatabase;
  let factory: TestDataFactory;
  let repository: DrizzleCapabilityRepository;

  beforeAll(async () => {
    testDb = await createTestDatabase();
    factory = new TestDataFactory(testDb.drizzleService);
    repository = new DrizzleCapabilityRepository(testDb.drizzleService);
  });

  afterEach(async () => {
    await resetDatabase(testDb.drizzleService);
  });

  afterAll(async () => {
    await testDb.stop();
  });

  const hoursFromNow = (hours: number) =>
    new Date(Date.now() + hours * 3_600_000);
  const anAdmin = async () =>
    (await factory.userRole().withRole('admin').create()).userId;

  it('grants a capability to an admin, then reads it while in force', async () => {
    const admin = await anAdmin();
    const end = hoursFromNow(24);

    expect(
      await repository.grant(
        admin,
        { capability: 'moderators.manage', expiresAt: end },
        'boss',
      ),
    ).toBe('written');

    expect(await repository.findInForce(admin, new Date())).toEqual([
      { capability: 'moderators.manage', expiresAt: end },
    ]);
  });

  it('ignores a capability whose end has passed, without deleting it', async () => {
    const admin = await anAdmin();
    await repository.grant(
      admin,
      { capability: 'sanctions.long', expiresAt: hoursFromNow(1) },
      'boss',
    );

    expect(await repository.findInForce(admin, hoursFromNow(2))).toEqual([]);
    expect(
      await testDb.drizzleService.db.select().from(adminCapabilities),
    ).toHaveLength(1);
  });

  it('answers unchanged for the same end date, and changes the date otherwise', async () => {
    const admin = await anAdmin();
    await repository.grant(
      admin,
      { capability: 'sanctions.long', expiresAt: null },
      'boss',
    );

    expect(
      await repository.grant(
        admin,
        { capability: 'sanctions.long', expiresAt: null },
        'boss',
      ),
    ).toBe('unchanged');
    const end = hoursFromNow(48);
    expect(
      await repository.grant(
        admin,
        { capability: 'sanctions.long', expiresAt: end },
        'boss',
      ),
    ).toBe('written');
    expect(await repository.findInForce(admin, new Date())).toEqual([
      { capability: 'sanctions.long', expiresAt: end },
    ]);
  });

  it.each(['moderator', 'super_admin'] as const)(
    'writes nothing for a %s, and says so',
    async (role) => {
      const { userId } = await factory.userRole().withRole(role).create();

      expect(
        await repository.grant(
          userId,
          { capability: 'sanctions.long', expiresAt: null },
          'boss',
        ),
      ).toBe('not_admin');
      expect(
        await testDb.drizzleService.db.select().from(adminCapabilities),
      ).toEqual([]);
    },
  );

  it('writes nothing for a plain user', async () => {
    const user = await factory.user().create();

    expect(
      await repository.grant(
        user.id,
        { capability: 'sanctions.long', expiresAt: null },
        'boss',
      ),
    ).toBe('not_admin');
  });

  it('loses the capabilities with the role (cascade)', async () => {
    const admin = await anAdmin();
    await repository.grant(
      admin,
      { capability: 'moderators.manage', expiresAt: null },
      'boss',
    );

    await testDb.drizzleService.db
      .delete(userRoles)
      .where(eq(userRoles.userId, admin));

    expect(
      await testDb.drizzleService.db.select().from(adminCapabilities),
    ).toEqual([]);
  });

  it('takes a capability back, once', async () => {
    const admin = await anAdmin();
    await repository.grant(
      admin,
      { capability: 'moderators.manage', expiresAt: null },
      'boss',
    );

    expect(await repository.revoke(admin, 'moderators.manage')).toBe(true);
    expect(await repository.revoke(admin, 'moderators.manage')).toBe(false);
  });

  it('reads several admins at once, each with their own capabilities', async () => {
    const first = await anAdmin();
    const second = await anAdmin();
    await repository.grant(
      first,
      { capability: 'moderators.manage', expiresAt: null },
      'boss',
    );
    await repository.grant(
      first,
      { capability: 'sanctions.long', expiresAt: null },
      'boss',
    );

    const byUser = await repository.findInForceFor([first, second], new Date());

    expect(byUser.get(first)?.map((grant) => grant.capability)).toEqual([
      'moderators.manage',
      'sanctions.long',
    ]);
    expect(byUser.get(second)).toBeUndefined();
  });
});
