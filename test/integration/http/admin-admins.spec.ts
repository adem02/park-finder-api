import request from 'supertest';
import {
  moderationLog,
  sanctions,
} from '../../../src/infrastructure/orm/drizzle/schema';
import { UserRoleBuilder } from '../support/builders/user-role.builder';
import { createTestApp, TestApp } from '../support/http/create-test-app';

interface MeBody {
  role: string;
  permissions: string[];
}

describe('Appointing and removing admins (HTTP integration)', () => {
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

  const appoint = (token: string, userId: string, body: object = {}) =>
    request(testApp.server)
      .put(`/admin/admins/${userId}`)
      .set('Authorization', `Bearer ${token}`)
      .send(body);

  const remove = (token: string, userId: string, body: object = {}) =>
    request(testApp.server)
      .delete(`/admin/admins/${userId}`)
      .set('Authorization', `Bearer ${token}`)
      .send(body);

  const meOf = async (userId: string) => {
    const response = await request(testApp.server)
      .get('/users/me')
      .set('Authorization', `Bearer ${await testApp.tokenFor(userId)}`)
      .expect(200);
    return response.body as MeBody;
  };

  const logRows = () => testApp.drizzle.db.select().from(moderationLog);

  const muteFor = async (userId: string, issuerId: string) =>
    testApp.drizzle.db.insert(sanctions).values({
      id: `mute-${userId}`,
      userId,
      type: 'mute',
      reason: 'Insultes',
      startsAt: new Date(Date.now() - 3_600_000),
      endsAt: new Date(Date.now() + 24 * 3_600_000),
      issuedById: issuerId,
      issuedByRole: 'admin',
    });

  describe('appointing', () => {
    it('makes a user an admin: they get the admin permissions, and it is logged with the reason', async () => {
      const boss = await signedInAs('super_admin');
      const karim = await testApp.factory.user().create();

      await appoint(boss.token, karim.id, {
        reason: 'Gère le centre-ville',
      }).expect(204);

      const me = await meOf(karim.id);
      expect(me.role).toBe('admin');
      expect(me.permissions).not.toContain('admins.manage');
      const [entry] = await logRows();
      expect(entry).toMatchObject({
        actor: boss.userId,
        actorRole: 'super_admin',
        action: 'admin.appointed',
        targetType: 'user',
        targetId: karim.id,
        reason: 'Gère le centre-ville',
        metadata: null,
      });
    });

    it('promotes a moderator in one go, and logs the role they had', async () => {
      const boss = await signedInAs('super_admin');
      const { userId } = await testApp.factory
        .userRole()
        .withRole('moderator')
        .create();

      await appoint(boss.token, userId).expect(204);

      expect((await meOf(userId)).role).toBe('admin');
      const [entry] = await logRows();
      expect(entry).toMatchObject({
        action: 'admin.appointed',
        metadata: { previousRole: 'moderator' },
      });
    });

    it('changes nothing and logs nothing for someone already an admin', async () => {
      const boss = await signedInAs('super_admin');
      const { userId } = await testApp.factory
        .userRole()
        .withRole('admin')
        .create();

      await appoint(boss.token, userId).expect(204);

      expect(await logRows()).toEqual([]);
    });

    it('keeps one admin role and one entry when two promotions arrive at once', async () => {
      const boss = await signedInAs('super_admin');
      const { userId } = await testApp.factory
        .userRole()
        .withRole('moderator')
        .create();

      const responses = await Promise.all([
        appoint(boss.token, userId),
        appoint(boss.token, userId),
      ]);

      expect(responses.map((response) => response.status)).toEqual([204, 204]);
      expect((await meOf(userId)).role).toBe('admin');
      expect(await logRows()).toHaveLength(1);
    });

    it.each(['moderator', 'admin'] as const)(
      'refuses a %s (no admins.manage) and changes nothing',
      async (role) => {
        const actor = await signedInAs(role);
        const karim = await testApp.factory.user().create();

        await appoint(actor.token, karim.id).expect(403);

        expect((await meOf(karim.id)).role).toBe('user');
        expect(await logRows()).toEqual([]);
      },
    );

    it('refuses to touch another super-admin, or oneself', async () => {
      const boss = await signedInAs('super_admin');
      const other = await signedInAs('super_admin');

      await appoint(boss.token, other.userId).expect(403);
      const self = await appoint(boss.token, boss.userId).expect(403);

      expect((self.body as { error: string }).error).toBe(
        'CannotModerateSelfException',
      );
      expect((await meOf(other.userId)).role).toBe('super_admin');
    });

    it('refuses a person whose voice is cut right now (409), and changes nothing', async () => {
      const boss = await signedInAs('super_admin');
      const karim = await testApp.factory.user().create();
      await muteFor(karim.id, boss.userId);

      const response = await appoint(boss.token, karim.id).expect(409);

      expect((response.body as { error: string }).error).toBe(
        'CannotAppointMutedPersonException',
      );
      expect((await meOf(karim.id)).role).toBe('user');
      expect(await logRows()).toEqual([]);
    });

    it('answers not found for an unknown user', async () => {
      const boss = await signedInAs('super_admin');

      await appoint(boss.token, 'nobody').expect(404);
    });

    it('refuses an unknown field in the body', async () => {
      const boss = await signedInAs('super_admin');
      const karim = await testApp.factory.user().create();

      await appoint(boss.token, karim.id, { role: 'super_admin' }).expect(400);
      expect((await meOf(karim.id)).role).toBe('user');
    });

    it('stops a super-admin whose role is removed during the session', async () => {
      const boss = await signedInAs('super_admin');
      const karim = await testApp.factory.user().create();
      await UserRoleBuilder.remove(testApp.drizzle, boss.userId);

      await appoint(boss.token, karim.id).expect(403);

      expect((await meOf(karim.id)).role).toBe('user');
    });
  });

  describe('removing', () => {
    it('takes an admin back to a plain user, not to moderator, and logs it', async () => {
      const boss = await signedInAs('super_admin');
      const admin = await signedInAs('admin');

      await remove(boss.token, admin.userId, {
        reason: 'Plus disponible',
      }).expect(204);

      expect((await meOf(admin.userId)).role).toBe('user');
      const [entry] = await logRows();
      expect(entry).toMatchObject({
        action: 'admin.removed',
        targetId: admin.userId,
        reason: 'Plus disponible',
      });
    });

    it('stops the removed admin at once: the same token gets 403 on the team routes', async () => {
      const boss = await signedInAs('super_admin');
      const admin = await signedInAs('admin');

      await remove(boss.token, admin.userId).expect(204);

      await request(testApp.server)
        .get('/moderation/reports')
        .set('Authorization', `Bearer ${admin.token}`)
        .expect(403);
    });

    it('changes nothing for a plain user, and refuses a moderator (another team role)', async () => {
      const boss = await signedInAs('super_admin');
      const karim = await testApp.factory.user().create();
      const { userId: modo } = await testApp.factory
        .userRole()
        .withRole('moderator')
        .create();

      await remove(boss.token, karim.id).expect(204);
      await remove(boss.token, modo).expect(409);

      expect((await meOf(modo)).role).toBe('moderator');
      expect(await logRows()).toEqual([]);
    });

    it('refuses an admin removing another admin', async () => {
      const admin = await signedInAs('admin');
      const other = await signedInAs('admin');

      await remove(admin.token, other.userId).expect(403);
      expect((await meOf(other.userId)).role).toBe('admin');
    });
  });
});
