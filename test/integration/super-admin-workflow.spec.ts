import { eq } from 'drizzle-orm';
import { GrantSuperAdminUseCase } from '../../src/application/moderation/GrantSuperAdmin.use-case';
import { RevokeSuperAdminUseCase } from '../../src/application/moderation/RevokeSuperAdmin.use-case';
import { LastSuperAdminException } from '../../src/domain/exceptions/LastSuperAdmin.exception';
import { WorkflowOperatorVO } from '../../src/domain/value-objects/WorkflowOperator.vo';
import { DrizzleTransactionRunner } from '../../src/infrastructure/orm/drizzle/DrizzleTransactionRunner';
import {
  moderationLog,
  userRoles,
} from '../../src/infrastructure/orm/drizzle/schema';
import { DrizzleModerationLog } from '../../src/infrastructure/orm/repositories/DrizzleModerationLog.repository';
import { DrizzleUserRepository } from '../../src/infrastructure/orm/repositories/DrizzleUser.repository';
import { DrizzleUserRoleRepository } from '../../src/infrastructure/orm/repositories/DrizzleUserRole.repository';
import {
  createTestDatabase,
  TestDatabase,
} from './support/database/create-test-database';
import { resetDatabase } from './support/database/reset-database';
import { TestDataFactory } from './support/factories/test-data.factory';

/** The same wiring as scripts/super-admin/main.ts, on the test database. */
describe('Super-admin workflow use cases (integration)', () => {
  let testDb: TestDatabase;
  let factory: TestDataFactory;
  let grant: GrantSuperAdminUseCase;
  let revoke: RevokeSuperAdminUseCase;
  const operator = WorkflowOperatorVO.create('adem02', '987654321');

  const roleRowOf = async (userId: string) => {
    const [row] = await testDb.drizzleService.db
      .select()
      .from(userRoles)
      .where(eq(userRoles.userId, userId));
    return row;
  };
  const logRows = () => testDb.drizzleService.db.select().from(moderationLog);

  beforeAll(async () => {
    testDb = await createTestDatabase();
    factory = new TestDataFactory(testDb.drizzleService);
    const db = testDb.drizzleService;
    const dependencies = [
      new DrizzleUserRepository(db),
      new DrizzleUserRoleRepository(db),
      new DrizzleModerationLog(db),
      new DrizzleTransactionRunner(db),
    ] as const;
    grant = new GrantSuperAdminUseCase(...dependencies);
    revoke = new RevokeSuperAdminUseCase(...dependencies);
  });

  afterEach(async () => {
    await resetDatabase(testDb.drizzleService);
  });

  afterAll(async () => {
    await testDb.stop();
  });

  it('makes a plain user super-admin, accepted by the database CHECK, and logs the run', async () => {
    const user = await factory.user().create();

    expect(await grant.execute({ operator, targetUserId: user.id })).toBe(
      'granted',
    );

    expect(await roleRowOf(user.id)).toMatchObject({
      role: 'super_admin',
      grantedBy: 'github:adem02',
    });
    const [entry] = await logRows();
    expect(entry).toMatchObject({
      actor: 'github:adem02',
      actorRole: 'workflow',
      action: 'super_admin.granted',
      targetId: user.id,
      metadata: { runId: '987654321', previousRole: 'user' },
    });
  });

  it('replaces a moderator role and logs it', async () => {
    const { userId } = await factory.userRole().withRole('moderator').create();

    await grant.execute({ operator, targetUserId: userId });

    expect((await roleRowOf(userId)).role).toBe('super_admin');
    const [entry] = await logRows();
    expect(entry.metadata).toEqual({
      runId: '987654321',
      previousRole: 'moderator',
    });
  });

  it('can run twice: one role, one log entry', async () => {
    const user = await factory.user().create();

    await grant.execute({ operator, targetUserId: user.id });
    expect(await grant.execute({ operator, targetUserId: user.id })).toBe(
      'already_super_admin',
    );

    expect(await logRows()).toHaveLength(1);
  });

  it('revokes a super-admin when another one remains', async () => {
    await factory.userRole().withRole('super_admin').create();
    const { userId } = await factory
      .userRole()
      .withRole('super_admin')
      .create();

    expect(await revoke.execute({ operator, targetUserId: userId })).toBe(
      'revoked',
    );

    expect(await roleRowOf(userId)).toBeUndefined();
    const [entry] = await logRows();
    expect(entry).toMatchObject({
      action: 'super_admin.revoked',
      metadata: { runId: '987654321' },
    });
  });

  it('refuses to revoke the last super-admin, and changes nothing', async () => {
    const { userId } = await factory
      .userRole()
      .withRole('super_admin')
      .create();

    await expect(
      revoke.execute({ operator, targetUserId: userId }),
    ).rejects.toThrow(LastSuperAdminException);

    expect((await roleRowOf(userId)).role).toBe('super_admin');
    expect(await logRows()).toEqual([]);
  });
});
