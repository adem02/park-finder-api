import { eq, sql } from 'drizzle-orm';
import { DrizzleTransactionRunner } from '../../src/infrastructure/orm/drizzle/DrizzleTransactionRunner';
import { DrizzleUserRoleRepository } from '../../src/infrastructure/orm/repositories/DrizzleUserRole.repository';
import { DrizzleModerationLog } from '../../src/infrastructure/orm/repositories/DrizzleModerationLog.repository';
import {
  moderationLog,
  userRoles,
} from '../../src/infrastructure/orm/drizzle/schema';
import { ModerationEntry } from '../../src/domain/entities/ModerationEntry';
import { ActorVO } from '../../src/domain/value-objects/Actor.vo';
import { RoleVO } from '../../src/domain/value-objects/Role.vo';
import {
  createTestDatabase,
  TestDatabase,
} from './support/database/create-test-database';
import { resetDatabase } from './support/database/reset-database';
import { TestDataFactory } from './support/factories/test-data.factory';

describe('DrizzleTransactionRunner (integration)', () => {
  let testDb: TestDatabase;
  let factory: TestDataFactory;
  let runner: DrizzleTransactionRunner;
  let roles: DrizzleUserRoleRepository;
  let log: DrizzleModerationLog;

  const entryFor = (targetUserId: string) =>
    ModerationEntry.appointed({
      id: `entry-${targetUserId}`,
      role: 'moderator',
      previousRole: 'user',
      actor: ActorVO.create('admin-1', RoleVO.create('super_admin')),
      targetUserId,
      at: new Date(),
    });

  const rolesOf = (userId: string) =>
    testDb.drizzleService.db
      .select()
      .from(userRoles)
      .where(eq(userRoles.userId, userId));

  const logRows = () => testDb.drizzleService.db.select().from(moderationLog);

  beforeAll(async () => {
    testDb = await createTestDatabase();
    factory = new TestDataFactory(testDb.drizzleService);
    runner = new DrizzleTransactionRunner(testDb.drizzleService);
    roles = new DrizzleUserRoleRepository(testDb.drizzleService);
    log = new DrizzleModerationLog(testDb.drizzleService);
  });

  afterEach(async () => {
    await resetDatabase(testDb.drizzleService);
  });

  afterAll(async () => {
    await testDb.stop();
  });

  it('commits every write made by different repositories together', async () => {
    const user = await factory.user().create();

    await runner.run(async () => {
      await roles.grant(user.id, 'moderator', 'admin-1');
      await log.append(entryFor(user.id));
    });

    expect(await rolesOf(user.id)).toHaveLength(1);
    expect(await logRows()).toHaveLength(1);
  });

  it('undoes the first write when the second one fails', async () => {
    const user = await factory.user().create();

    await expect(
      runner.run(async () => {
        await roles.grant(user.id, 'moderator', 'admin-1');
        throw new Error('log write failed');
      }),
    ).rejects.toThrow('log write failed');

    expect(await rolesOf(user.id)).toEqual([]);
    expect(await logRows()).toEqual([]);
  });

  it("joins a repository's own transaction instead of committing it apart", async () => {
    const user = await factory.user().create();

    await expect(
      runner.run(async () => {
        // A repository opening its own transaction gets a savepoint inside ours.
        await testDb.drizzleService.db.transaction(async (tx) => {
          await tx.insert(userRoles).values({
            userId: user.id,
            role: 'moderator',
            grantedBy: 'admin-1',
          });
        });
        throw new Error('later failure');
      }),
    ).rejects.toThrow('later failure');

    expect(await rolesOf(user.id)).toEqual([]);
  });

  it('joins the running transaction when called again inside it', async () => {
    const user = await factory.user().create();

    await expect(
      runner.run(async () => {
        await runner.run(() => roles.grant(user.id, 'moderator', 'admin-1'));
        throw new Error('outer failure');
      }),
    ).rejects.toThrow('outer failure');

    expect(await rolesOf(user.id)).toEqual([]);
  });

  it('leaves queries outside run() on the plain database', async () => {
    const user = await factory.user().create();

    await roles.grant(user.id, 'moderator', 'admin-1');

    expect(await rolesOf(user.id)).toHaveLength(1);
  });

  describe('moderation_log is append-only', () => {
    it('refuses to change an entry', async () => {
      const user = await factory.user().create();
      await log.append(entryFor(user.id));

      await expect(
        testDb.drizzleService.db
          .update(moderationLog)
          .set({ reason: 'rewritten' }),
      ).rejects.toThrow();
    });

    it('refuses to delete an entry', async () => {
      const user = await factory.user().create();
      await log.append(entryFor(user.id));

      await expect(
        testDb.drizzleService.db.delete(moderationLog),
      ).rejects.toThrow();
      expect(await logRows()).toHaveLength(1);
    });

    it('lets the yearly purge delete entries, inside its own transaction only', async () => {
      const user = await factory.user().create();
      await log.append(entryFor(user.id));

      await testDb.drizzleService.db.transaction(async (tx) => {
        await tx.execute(sql`SET LOCAL placegratos.purge = 'on'`);
        await tx.delete(moderationLog);
      });

      expect(await logRows()).toEqual([]);
    });
  });
});
