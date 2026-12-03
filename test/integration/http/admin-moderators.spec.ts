import request from 'supertest';
import { eq } from 'drizzle-orm';
import {
  moderationLog,
  sanctions,
  userRoles,
} from '../../../src/infrastructure/orm/drizzle/schema';
import { UserRoleBuilder } from '../support/builders/user-role.builder';
import { createTestApp, TestApp } from '../support/http/create-test-app';

interface MeBody {
  role: string;
  badges: { name: string }[];
}

describe('Appointing and removing moderators (HTTP integration)', () => {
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
      .put(`/admin/moderators/${userId}`)
      .set('Authorization', `Bearer ${token}`)
      .send(body);

  const remove = (token: string, userId: string) =>
    request(testApp.server)
      .delete(`/admin/moderators/${userId}`)
      .set('Authorization', `Bearer ${token}`);

  const meOf = async (userId: string) => {
    const response = await request(testApp.server)
      .get('/users/me')
      .set('Authorization', `Bearer ${await testApp.tokenFor(userId)}`)
      .expect(200);
    return response.body as MeBody;
  };

  const logRows = () => testApp.drizzle.db.select().from(moderationLog);

  describe('appointing', () => {
    it('makes a user a moderator: they see the role and the Gardien badge, and it is logged', async () => {
      const admin = await signedInAs('super_admin');
      const karim = await testApp.factory.user().create();

      await appoint(admin.token, karim.id, {
        reason: 'Knows Reims well',
      }).expect(204);

      const me = await meOf(karim.id);
      expect(me.role).toBe('moderator');
      expect(me.badges.map((badge) => badge.name)).toContain('Gardien');

      const [entry] = await logRows();
      expect(entry).toMatchObject({
        actor: admin.userId,
        actorRole: 'super_admin',
        action: 'moderator.appointed',
        targetType: 'user',
        targetId: karim.id,
        reason: 'Knows Reims well',
      });
    });

    it.each(['moderator', 'admin'] as const)(
      'refuses a %s (no moderators.manage) and changes nothing',
      async (role) => {
        const actor = await signedInAs(role);
        const karim = await testApp.factory.user().create();

        await appoint(actor.token, karim.id).expect(403);

        expect((await meOf(karim.id)).role).toBe('user');
        expect(await logRows()).toEqual([]);
      },
    );

    it('refuses a plain user', async () => {
      const someone = await testApp.factory.user().create();
      const karim = await testApp.factory.user().create();

      await appoint(await testApp.tokenFor(someone.id), karim.id).expect(403);
    });

    it('refuses an anonymous request', async () => {
      const karim = await testApp.factory.user().create();

      await request(testApp.server)
        .put(`/admin/moderators/${karim.id}`)
        .expect(401);
    });

    it('refuses appointing oneself', async () => {
      const admin = await signedInAs('super_admin');

      const response = await appoint(admin.token, admin.userId).expect(403);

      expect((response.body as { error: string }).error).toBe(
        'CannotModerateSelfException',
      );
    });

    it('changes nothing and logs nothing for someone already a moderator', async () => {
      const admin = await signedInAs('super_admin');
      const karim = await testApp.factory.user().create();
      await appoint(admin.token, karim.id).expect(204);

      await appoint(admin.token, karim.id).expect(204);

      expect(await logRows()).toHaveLength(1);
    });

    it('keeps one role and one log entry when two appointments arrive at once', async () => {
      const admin = await signedInAs('super_admin');
      const karim = await testApp.factory.user().create();

      const responses = await Promise.all([
        appoint(admin.token, karim.id),
        appoint(admin.token, karim.id),
      ]);

      expect(responses.map((response) => response.status)).toEqual([204, 204]);
      expect(
        await testApp.drizzle.db
          .select()
          .from(userRoles)
          .where(eq(userRoles.userId, karim.id)),
      ).toHaveLength(1);
      expect(await logRows()).toHaveLength(1);
    });

    it('refuses to turn an admin into a moderator', async () => {
      const admin = await signedInAs('super_admin');
      const { userId } = await testApp.factory
        .userRole()
        .withRole('admin')
        .create();

      await appoint(admin.token, userId).expect(409);
      expect((await meOf(userId)).role).toBe('admin');
    });

    it('refuses a person whose voice is cut right now (409, D7), and changes nothing', async () => {
      const admin = await signedInAs('super_admin');
      const karim = await testApp.factory.user().create();
      await testApp.drizzle.db.insert(sanctions).values({
        id: 'mute-karim',
        userId: karim.id,
        type: 'mute',
        reason: 'Insultes',
        startsAt: new Date(Date.now() - 3_600_000),
        endsAt: null,
        issuedById: admin.userId,
        issuedByRole: 'super_admin',
      });

      const response = await appoint(admin.token, karim.id).expect(409);

      expect((response.body as { error: string }).error).toBe(
        'CannotAppointMutedPersonException',
      );
      expect((await meOf(karim.id)).role).toBe('user');
      expect(await logRows()).toEqual([]);
    });

    it('answers not found for an unknown user or a deleted account', async () => {
      const admin = await signedInAs('super_admin');
      const deleted = await testApp.factory
        .user()
        .withUsername('compte-supprime-0123456789ab')
        .create();

      await appoint(admin.token, 'nobody').expect(404);
      await appoint(admin.token, deleted.id).expect(404);
      expect(await logRows()).toEqual([]);
    });

    it('refuses a reason longer than 500 characters, or an unknown field', async () => {
      const admin = await signedInAs('super_admin');
      const karim = await testApp.factory.user().create();

      await appoint(admin.token, karim.id, { reason: 'a'.repeat(501) }).expect(
        400,
      );
      await appoint(admin.token, karim.id, { role: 'admin' }).expect(400);
      expect((await meOf(karim.id)).role).toBe('user');
    });

    it('stops a super-admin whose role is removed during the session', async () => {
      const admin = await signedInAs('super_admin');
      const karim = await testApp.factory.user().create();
      await UserRoleBuilder.remove(testApp.drizzle, admin.userId);

      await appoint(admin.token, karim.id).expect(403);

      expect((await meOf(karim.id)).role).toBe('user');
      expect(await logRows()).toEqual([]);
    });
  });

  describe('removing', () => {
    it('takes the role back: no more Gardien badge, and it is logged', async () => {
      const admin = await signedInAs('super_admin');
      const karim = await testApp.factory.user().create();
      await appoint(admin.token, karim.id).expect(204);

      await remove(admin.token, karim.id).expect(204);

      const me = await meOf(karim.id);
      expect(me.role).toBe('user');
      expect(me.badges.map((badge) => badge.name)).not.toContain('Gardien');
      expect((await logRows()).map((row) => row.action).sort()).toEqual([
        'moderator.appointed',
        'moderator.removed',
      ]);
    });

    it('changes nothing and logs nothing for someone who is not a moderator', async () => {
      const admin = await signedInAs('super_admin');
      const karim = await testApp.factory.user().create();

      await remove(admin.token, karim.id).expect(204);

      expect(await logRows()).toEqual([]);
    });

    it('refuses a moderator removing another moderator', async () => {
      const moderator = await signedInAs('moderator');
      const { userId } = await testApp.factory
        .userRole()
        .withRole('moderator')
        .create();

      await remove(moderator.token, userId).expect(403);
      expect((await meOf(userId)).role).toBe('moderator');
    });
  });
});
