import request from 'supertest';
import { sanctions } from '../../../src/infrastructure/orm/drizzle/schema';
import { createTestApp, TestApp } from '../support/http/create-test-app';

interface MemberBody {
  userId: string;
  username: string;
  role: string;
  grantedAt: string;
  grantedBy: {
    kind: string;
    id?: string;
    username?: string | null;
    login?: string;
  };
  canRemove: boolean;
}

interface SearchBody {
  userId: string;
  username: string;
  role: string;
  isMuted: boolean;
  canAppointAs: string[];
}

describe('The « Équipe » tab: team list and person search (HTTP integration)', () => {
  let testApp: TestApp;

  beforeAll(async () => {
    testApp = await createTestApp();
  });

  afterEach(async () => {
    await testApp.reset();
  });

  afterAll(async () => {
    await testApp.close();
  });

  const get = (token: string, path: string) =>
    request(testApp.server).get(path).set('Authorization', `Bearer ${token}`);

  const named = (username: string) =>
    testApp.factory.user().withUsername(username).create();

  /** A super-admin (patron), an admin he named (chef), a moderator chef named (modo). */
  const team = async () => {
    const patron = await named('patron');
    await testApp.factory
      .userRole()
      .forUser(patron.id)
      .withRole('super_admin')
      .grantedByWhom('github:ahmed')
      .create();
    const chef = await named('chef');
    await testApp.factory
      .userRole()
      .forUser(chef.id)
      .withRole('admin')
      .grantedByWhom(patron.id)
      .create();
    const modo = await named('modo');
    await testApp.factory
      .userRole()
      .forUser(modo.id)
      .withRole('moderator')
      .grantedByWhom(chef.id)
      .create();
    return {
      patron: { id: patron.id, token: await testApp.tokenFor(patron.id) },
      chef: { id: chef.id, token: await testApp.tokenFor(chef.id) },
      modo: { id: modo.id, token: await testApp.tokenFor(modo.id) },
    };
  };

  describe('GET /admin/team', () => {
    it('shows the whole team to the super-admin, who named whom, and who he may remove', async () => {
      const { patron, chef, modo } = await team();

      const { members } = (await get(patron.token, '/admin/team').expect(200))
        .body as {
        members: MemberBody[];
      };

      expect(
        members.map((member) => [
          member.username,
          member.role,
          member.canRemove,
        ]),
      ).toEqual([
        ['patron', 'super_admin', false],
        ['chef', 'admin', true],
        ['modo', 'moderator', true],
      ]);
      expect(members.map((member) => member.grantedBy)).toEqual([
        { kind: 'workflow', login: 'ahmed' },
        { kind: 'user', id: patron.id, username: 'patron' },
        { kind: 'user', id: chef.id, username: 'chef' },
      ]);
      expect(members.map((member) => member.userId)).toEqual([
        patron.id,
        chef.id,
        modo.id,
      ]);
      // Never an e-mail.
      expect(JSON.stringify(members)).not.toContain('@');
    });

    it.each(['chef', 'modo'] as const)(
      'refuses %s (no moderators.manage before the capabilities)',
      async (who) => {
        const people = await team();

        await get(people[who].token, '/admin/team').expect(403);
      },
    );

    it('refuses a plain user and an anonymous request', async () => {
      const someone = await named('someone');

      await get(await testApp.tokenFor(someone.id), '/admin/team').expect(403);
      await request(testApp.server).get('/admin/team').expect(401);
    });
  });

  describe('GET /admin/users', () => {
    it('finds people by the start of their username, with the roles the super-admin may give them', async () => {
      const { patron } = await team();
      await named('karim');
      const muted = await named('kader');
      await testApp.drizzle.db.insert(sanctions).values({
        id: 'mute-kader',
        userId: muted.id,
        type: 'mute',
        reason: 'Insultes',
        startsAt: new Date(Date.now() - 3_600_000),
        endsAt: new Date(Date.now() + 24 * 3_600_000),
        issuedById: patron.id,
        issuedByRole: 'super_admin',
      });
      const modo2 = await named('kamodo');
      await testApp.factory
        .userRole()
        .forUser(modo2.id)
        .withRole('moderator')
        .create();

      const { users } = (
        await get(patron.token, '/admin/users?q=KA').expect(200)
      ).body as {
        users: SearchBody[];
      };

      expect(
        users.map((user) => [
          user.username,
          user.role,
          user.isMuted,
          user.canAppointAs,
        ]),
      ).toEqual([
        ['kader', 'user', true, []],
        ['kamodo', 'moderator', false, ['admin']],
        ['karim', 'user', false, ['moderator', 'admin']],
      ]);
      expect(JSON.stringify(users)).not.toContain('@');
    });

    it('shows team members too, with nothing to give them', async () => {
      const { patron } = await team();

      const { users } = (
        await get(patron.token, '/admin/users?q=ch').expect(200)
      ).body as {
        users: SearchBody[];
      };

      expect(users).toEqual([
        expect.objectContaining({
          username: 'chef',
          role: 'admin',
          canAppointAs: [],
        }),
      ]);
    });

    it.each([
      ['a missing query', '/admin/users'],
      ['a one-letter query', '/admin/users?q=k'],
      ['a query longer than a username', `/admin/users?q=${'k'.repeat(51)}`],
    ])('refuses %s (400)', async (_label, path) => {
      const { patron } = await team();

      await get(patron.token, path).expect(400);
    });

    it('refuses an admin and a moderator (no moderators.manage before the capabilities)', async () => {
      const { chef, modo } = await team();

      await get(chef.token, '/admin/users?q=ka').expect(403);
      await get(modo.token, '/admin/users?q=ka').expect(403);
    });
  });
});
