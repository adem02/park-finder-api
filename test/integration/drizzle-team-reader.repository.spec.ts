import { DrizzleTeamReader } from '../../src/infrastructure/orm/repositories/DrizzleTeamReader.repository';
import { sanctions } from '../../src/infrastructure/orm/drizzle/schema';
import {
  createTestDatabase,
  TestDatabase,
} from './support/database/create-test-database';
import { resetDatabase } from './support/database/reset-database';
import { TestDataFactory } from './support/factories/test-data.factory';

describe('DrizzleTeamReader (integration)', () => {
  let testDb: TestDatabase;
  let factory: TestDataFactory;
  let reader: DrizzleTeamReader;

  beforeAll(async () => {
    testDb = await createTestDatabase();
    factory = new TestDataFactory(testDb.drizzleService);
    reader = new DrizzleTeamReader(testDb.drizzleService);
  });

  afterEach(async () => {
    await resetDatabase(testDb.drizzleService);
  });

  afterAll(async () => {
    await testDb.stop();
  });

  const named = (username: string) =>
    factory.user().withUsername(username).create();

  const muteRow = (
    userId: string,
    issuerId: string,
    endsInHours: number | null,
    liftedAt: Date | null = null,
  ) => ({
    id: `mute-${userId}-${String(endsInHours)}-${liftedAt ? 'lifted' : 'live'}`,
    userId,
    type: 'mute' as const,
    reason: 'x',
    startsAt: new Date(Date.now() - 48 * 3_600_000),
    endsAt:
      endsInHours === null
        ? null
        : new Date(Date.now() + endsInHours * 3_600_000),
    issuedById: issuerId,
    issuedByRole: 'admin' as const,
    liftedAt,
    liftedById: liftedAt ? issuerId : null,
  });

  describe('listMembers', () => {
    it('lists the roles in the scope, highest rank first then by username, with who granted them', async () => {
      const patron = await named('patron');
      await factory
        .userRole()
        .forUser(patron.id)
        .withRole('super_admin')
        .grantedByWhom('github:ahmed')
        .create();
      const chef = await named('chef');
      await factory
        .userRole()
        .forUser(chef.id)
        .withRole('admin')
        .grantedByWhom(patron.id)
        .create();
      const zoe = await named('zoe');
      await factory
        .userRole()
        .forUser(zoe.id)
        .withRole('moderator')
        .grantedByWhom(chef.id)
        .create();
      const alma = await named('alma');
      await factory
        .userRole()
        .forUser(alma.id)
        .withRole('moderator')
        .grantedByWhom('gone-account')
        .create();
      await named('plain');

      const members = await reader.listMembers([
        'moderator',
        'admin',
        'super_admin',
      ]);

      expect(members.map((member) => [member.username, member.role])).toEqual([
        ['patron', 'super_admin'],
        ['chef', 'admin'],
        ['alma', 'moderator'],
        ['zoe', 'moderator'],
      ]);
      expect(members.map((member) => member.grantedBy)).toEqual([
        { kind: 'workflow', login: 'ahmed' },
        { kind: 'user', id: patron.id, username: 'patron' },
        { kind: 'user', id: 'gone-account', username: null },
        { kind: 'user', id: chef.id, username: 'chef' },
      ]);
      expect(members[0]?.grantedAt).toBeInstanceOf(Date);
    });

    it('keeps to the scope', async () => {
      await factory.userRole().withRole('admin').create();
      const { userId } = await factory
        .userRole()
        .withRole('moderator')
        .create();

      const members = await reader.listMembers(['moderator']);

      expect(members.map((member) => member.userId)).toEqual([userId]);
    });

    it('returns nobody for an empty scope', async () => {
      await factory.userRole().withRole('moderator').create();

      expect(await reader.listMembers([])).toEqual([]);
    });
  });

  describe('searchUsers', () => {
    it('finds by the start of the username, case-insensitive, by username, with the role', async () => {
      const karim = await named('Karim51');
      await factory.userRole().forUser(karim.id).withRole('moderator').create();
      await named('kahina');
      await named('mika');

      const found = await reader.searchUsers('KA', 10);

      expect(found.map((person) => [person.username, person.role])).toEqual([
        ['kahina', 'user'],
        ['Karim51', 'moderator'],
      ]);
      // Never an e-mail.
      expect(Object.keys(found[0] ?? {}).sort()).toEqual([
        'isMuted',
        'role',
        'userId',
        'username',
      ]);
    });

    it('takes % and _ literally', async () => {
      await named('a_b');
      await named('axb');
      await named('a%c');

      expect(
        (await reader.searchUsers('a_', 10)).map((person) => person.username),
      ).toEqual(['a_b']);
      expect(
        (await reader.searchUsers('a%', 10)).map((person) => person.username),
      ).toEqual(['a%c']);
    });

    it('leaves out the system account and deleted accounts', async () => {
      await named('compte-supprime-0123456789ab');
      await named('placier');

      expect(
        (await reader.searchUsers('pla', 10)).map((person) => person.username),
      ).toEqual(['placier']);
      expect(await reader.searchUsers('compte', 10)).toEqual([]);
    });

    it('says who is muted right now: not after the end, not once lifted', async () => {
      const issuer = await named('issuer');
      const live = await named('mute-live');
      const forever = await named('mute-forever');
      const ended = await named('mute-ended');
      const lifted = await named('mute-lifted');
      await testDb.drizzleService.db
        .insert(sanctions)
        .values([
          muteRow(live.id, issuer.id, 24),
          muteRow(forever.id, issuer.id, null),
          muteRow(ended.id, issuer.id, -1),
          muteRow(lifted.id, issuer.id, 24, new Date()),
        ]);

      const found = await reader.searchUsers('mute-', 10);

      expect(
        Object.fromEntries(
          found.map((person) => [person.username, person.isMuted]),
        ),
      ).toEqual({
        'mute-ended': false,
        'mute-forever': true,
        'mute-lifted': false,
        'mute-live': true,
      });
    });

    it('stops at the limit', async () => {
      for (const name of ['kaa', 'kab', 'kac']) await named(name);

      expect(await reader.searchUsers('ka', 2)).toHaveLength(2);
    });
  });
});
