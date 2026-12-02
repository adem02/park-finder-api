import request from 'supertest';
import { eq } from 'drizzle-orm';
import {
  adminCapabilities,
  moderationLog,
} from '../../../src/infrastructure/orm/drizzle/schema';
import { createTestApp, TestApp } from '../support/http/create-test-app';

interface MeBody {
  role: string;
  permissions: string[];
  capabilities: { name: string; expiresAt: string | null }[];
}

describe('Admin capabilities (HTTP integration)', () => {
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

  const signedInAs = async (role: 'moderator' | 'admin' | 'super_admin') => {
    const { userId } = await testApp.factory.userRole().withRole(role).create();
    return { userId, token: await testApp.tokenFor(userId) };
  };

  const as = (token: string) => ({
    put: (path: string, body: object = {}) =>
      request(testApp.server)
        .put(path)
        .set('Authorization', `Bearer ${token}`)
        .send(body),
    delete: (path: string, body: object = {}) =>
      request(testApp.server)
        .delete(path)
        .set('Authorization', `Bearer ${token}`)
        .send(body),
    get: (path: string) =>
      request(testApp.server).get(path).set('Authorization', `Bearer ${token}`),
    post: (path: string, body: object = {}) =>
      request(testApp.server)
        .post(path)
        .set('Authorization', `Bearer ${token}`)
        .send(body),
  });

  const capability = (userId: string, name: string) =>
    `/admin/admins/${userId}/capabilities/${name}`;

  const meOf = async (token: string) =>
    (await as(token).get('/users/me').expect(200)).body as MeBody;

  const logRows = () => testApp.drizzle.db.select().from(moderationLog);

  describe('granting and revoking', () => {
    it('grants moderators.manage: the admin sees it in /users/me, and it is logged with its end', async () => {
      const boss = await signedInAs('super_admin');
      const admin = await signedInAs('admin');
      const end = new Date(Date.now() + 30 * 24 * 3_600_000).toISOString();

      await as(boss.token)
        .put(capability(admin.userId, 'moderators.manage'), {
          expiresAt: end,
          reason: 'Renfort',
        })
        .expect(204);

      const me = await meOf(admin.token);
      expect(me.permissions).toContain('moderators.manage');
      expect(me.capabilities).toEqual([
        { name: 'moderators.manage', expiresAt: end },
      ]);
      const [entry] = await logRows();
      expect(entry).toMatchObject({
        actor: boss.userId,
        action: 'capability.granted',
        targetId: admin.userId,
        reason: 'Renfort',
        metadata: { capability: 'moderators.manage', expiresAt: end },
      });
    });

    it('changes nothing and logs nothing for the same capability and end, logs a new end', async () => {
      const boss = await signedInAs('super_admin');
      const admin = await signedInAs('admin');
      const path = capability(admin.userId, 'sanctions.long');

      await as(boss.token).put(path).expect(204);
      await as(boss.token).put(path).expect(204);
      expect(await logRows()).toHaveLength(1);

      await as(boss.token)
        .put(path, {
          expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        })
        .expect(204);
      expect(await logRows()).toHaveLength(2);
    });

    it('takes a capability back: the power goes at once, and it is logged', async () => {
      const boss = await signedInAs('super_admin');
      const admin = await signedInAs('admin');
      const path = capability(admin.userId, 'moderators.manage');
      await as(boss.token).put(path).expect(204);
      await as(admin.token).get('/admin/team').expect(200);

      await as(boss.token)
        .delete(path, { reason: 'Fin du renfort' })
        .expect(204);

      await as(admin.token).get('/admin/team').expect(403);
      expect((await logRows()).map((row) => row.action)).toEqual(
        expect.arrayContaining(['capability.granted', 'capability.revoked']),
      );
      await as(boss.token).delete(path).expect(204);
      expect(await logRows()).toHaveLength(2);
    });

    it.each(['moderator', 'admin'] as const)(
      'refuses a %s, even an admin holding the capability (no re-delegation)',
      async (role) => {
        const boss = await signedInAs('super_admin');
        const actor = await signedInAs(role);
        const admin = await signedInAs('admin');
        if (role === 'admin') {
          await as(boss.token)
            .put(capability(actor.userId, 'moderators.manage'))
            .expect(204);
        }

        await as(actor.token)
          .put(capability(admin.userId, 'moderators.manage'))
          .expect(403);
      },
    );

    it('refuses a capability for a moderator or a plain user (409, D5)', async () => {
      const boss = await signedInAs('super_admin');
      const { userId: modo } = await testApp.factory
        .userRole()
        .withRole('moderator')
        .create();
      const user = await testApp.factory.user().create();

      const response = await as(boss.token)
        .put(capability(modo, 'sanctions.long'))
        .expect(409);
      await as(boss.token)
        .put(capability(user.id, 'sanctions.long'))
        .expect(409);

      expect((response.body as { error: string }).error).toBe(
        'CapabilityForAdminsOnlyException',
      );
      expect(await logRows()).toEqual([]);
    });

    it.each([
      ['an unknown capability', 'users.view_personal_data', {}],
      [
        'an end date in the past',
        'sanctions.long',
        { expiresAt: '2020-01-01T00:00:00Z' },
      ],
      [
        'an end date that is not a date',
        'sanctions.long',
        { expiresAt: 'demain' },
      ],
      ['an unknown field', 'sanctions.long', { level: 3 }],
    ])('refuses %s (400)', async (_label, name, body) => {
      const boss = await signedInAs('super_admin');
      const admin = await signedInAs('admin');

      await as(boss.token)
        .put(capability(admin.userId, name), body)
        .expect(400);
      expect(await logRows()).toEqual([]);
    });
  });

  describe('what a capability unlocks', () => {
    it('lets an admin with moderators.manage see the moderators, appoint and remove one', async () => {
      const boss = await signedInAs('super_admin');
      const admin = await signedInAs('admin');
      await as(boss.token)
        .put(capability(admin.userId, 'moderators.manage'))
        .expect(204);
      const karim = await testApp.factory.user().create();

      await as(admin.token)
        .put(`/admin/moderators/${karim.id}`, { reason: 'Connaît Reims' })
        .expect(204);
      const { members } = (await as(admin.token).get('/admin/team').expect(200))
        .body as {
        members: { userId: string; role: string; canRemove: boolean }[];
      };
      await as(admin.token).delete(`/admin/moderators/${karim.id}`).expect(204);

      expect(members).toEqual([
        expect.objectContaining({
          userId: karim.id,
          role: 'moderator',
          canRemove: true,
        }),
      ]);
      // Never an admin: admins.manage stays with the super-admin.
      await as(admin.token).put(`/admin/admins/${karim.id}`).expect(403);
    });

    it('lets an admin with sanctions.long mute with no end', async () => {
      const boss = await signedInAs('super_admin');
      const admin = await signedInAs('admin');
      const user = await testApp.factory.user().create();
      const mute = () =>
        as(admin.token).post(`/moderation/users/${user.id}/mutes`, {
          duration: 'indefinite',
          reason: 'Récidive',
        });

      await mute().expect(403);
      await as(boss.token)
        .put(capability(admin.userId, 'sanctions.long'))
        .expect(204);
      await mute().expect(201);
    });

    it('stops working once its end has passed, without any job', async () => {
      const boss = await signedInAs('super_admin');
      const admin = await signedInAs('admin');
      await as(boss.token)
        .put(capability(admin.userId, 'moderators.manage'), {
          expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        })
        .expect(204);
      await as(admin.token).get('/admin/team').expect(200);

      await testApp.drizzle.db
        .update(adminCapabilities)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(adminCapabilities.userId, admin.userId));

      await as(admin.token).get('/admin/team').expect(403);
      expect((await meOf(admin.token)).capabilities).toEqual([]);
    });

    it('goes with the role: a removed then re-appointed admin starts with none', async () => {
      const boss = await signedInAs('super_admin');
      const admin = await signedInAs('admin');
      await as(boss.token)
        .put(capability(admin.userId, 'moderators.manage'))
        .expect(204);

      await as(boss.token).delete(`/admin/admins/${admin.userId}`).expect(204);
      await as(boss.token).put(`/admin/admins/${admin.userId}`).expect(204);

      expect((await meOf(admin.token)).capabilities).toEqual([]);
      await as(admin.token).get('/admin/team').expect(403);
    });

    it('shows each admin’s capabilities to the super-admin in the team list', async () => {
      const boss = await signedInAs('super_admin');
      const admin = await signedInAs('admin');
      await as(boss.token)
        .put(capability(admin.userId, 'sanctions.long'))
        .expect(204);

      const { members } = (await as(boss.token).get('/admin/team').expect(200))
        .body as {
        members: { userId: string; capabilities: { name: string }[] }[];
      };

      expect(
        members.find((member) => member.userId === admin.userId),
      ).toMatchObject({
        capabilities: [{ name: 'sanctions.long', expiresAt: null }],
      });
    });
  });
});
