import request from 'supertest';
import { eq } from 'drizzle-orm';
import {
  moderationLog,
  sanctions,
  userRoles,
} from '../../../src/infrastructure/orm/drizzle/schema';
import { SYSTEM_USER } from '../../../src/domain/constants/user.constants';
import type { StoredRole } from '../../../src/domain/types/role.types';
import { createTestApp, TestApp } from '../support/http/create-test-app';

interface MeBody {
  moderation: {
    sanctions: Record<string, unknown>[];
    decisions: { kind: string; state: string; reason: string }[];
  };
}
interface HistoryItem {
  type: string;
  inForce: boolean;
  issuedBy: { username: string | null; role: string };
  lifted: { reason: string | null } | null;
}

describe('Sanctions (HTTP integration)', () => {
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

  const member = async (role: StoredRole | null, username: string) => {
    const user = await testApp.factory.user().withUsername(username).create();
    if (role) {
      await testApp.factory.userRole().forUser(user.id).withRole(role).create();
    }
    return { id: user.id, token: await testApp.tokenFor(user.id) };
  };

  const as = (token: string) => ({
    get: (path: string) =>
      request(testApp.server).get(path).set('Authorization', `Bearer ${token}`),
    post: (path: string, body: object) =>
      request(testApp.server)
        .post(path)
        .set('Authorization', `Bearer ${token}`)
        .send(body),
    put: (path: string, body: object) =>
      request(testApp.server)
        .put(path)
        .set('Authorization', `Bearer ${token}`)
        .send(body),
  });

  const mute = (
    token: string,
    userId: string,
    duration: string,
    reason = 'Insultes',
  ) =>
    as(token).post(`/moderation/users/${userId}/mutes`, { duration, reason });

  const logActions = async () =>
    (await testApp.drizzle.db.select().from(moderationLog)).map(
      (row) => row.action,
    );

  const scene = async () => {
    const target = await member(null, 'cible');
    const moderator = await member('moderator', 'modo');
    const otherModerator = await member('moderator', 'modo2');
    const admin = await member('admin', 'chef');
    const superAdmin = await member('super_admin', 'patron');
    const parking = await testApp.factory.parking().create();
    const comment = (token: string) =>
      as(token).post(`/parkings/${parking.id}/comments`, {
        content: 'Bonjour',
      });
    return {
      target,
      moderator,
      otherModerator,
      admin,
      superAdmin,
      parking,
      comment,
    };
  };

  describe('muting', () => {
    it('stops a direct call to comment, with the reason and the end date (threat C1)', async () => {
      const { target, moderator, comment } = await scene();

      const issued = await mute(
        moderator.token,
        target.id,
        '24h',
        'Insultes répétées',
      ).expect(201);
      expect((issued.body as { id: string }).id).toEqual(expect.any(String));

      const refused = await comment(target.token).expect(403);
      expect((refused.body as { message: string }).message).toContain(
        'Insultes répétées',
      );
      expect(await logActions()).toEqual(['user.muted']);
    });

    it('shows the person their mute in /users/me, without who issued it', async () => {
      const { target, moderator } = await scene();
      await mute(moderator.token, target.id, '7d', 'Spam').expect(201);

      const me = (await as(target.token).get('/users/me').expect(200))
        .body as MeBody;

      expect(me.moderation.sanctions).toEqual([
        expect.objectContaining({
          type: 'mute',
          reason: 'Spam',
          endsAt: expect.any(String) as unknown,
        }),
      ]);
      expect(JSON.stringify(me.moderation)).not.toContain(moderator.id);
    });

    it('refuses a second mute while one runs (409); a warning is still possible', async () => {
      const { target, moderator, admin } = await scene();
      await mute(moderator.token, target.id, '24h').expect(201);

      await mute(admin.token, target.id, '30d').expect(409);
      await as(moderator.token)
        .post(`/moderation/users/${target.id}/warnings`, { reason: 'Rappel' })
        .expect(201);
    });

    it('lets only one of two simultaneous mutes through (the person is locked)', async () => {
      const { target, moderator, otherModerator } = await scene();

      const responses = await Promise.all([
        mute(moderator.token, target.id, '24h'),
        mute(otherModerator.token, target.id, '7d'),
      ]);

      expect(responses.map((response) => response.status).sort()).toEqual([
        201, 409,
      ]);
      expect(await testApp.drizzle.db.select().from(sanctions)).toHaveLength(1);
    });

    it('caps the duration by rank: moderator 7 days, admin 30, super-admin no limit', async () => {
      const { moderator, admin, superAdmin } = await scene();
      const a = await member(null, 'a');
      const b = await member(null, 'b');

      await mute(moderator.token, a.id, '30d').expect(403);
      await mute(admin.token, a.id, '30d').expect(201);
      await mute(admin.token, b.id, 'indefinite').expect(403);
      await mute(superAdmin.token, b.id, 'indefinite').expect(201);
    });

    it('lets someone whose mute has expired comment again (threat C6)', async () => {
      const { target, moderator, comment } = await scene();
      await testApp.drizzle.db.insert(sanctions).values({
        id: 'expired',
        userId: target.id,
        type: 'mute',
        reason: 'Ancien',
        startsAt: new Date(Date.now() - 48 * 3600_000),
        endsAt: new Date(Date.now() - 24 * 3600_000),
        issuedById: moderator.id,
        issuedByRole: 'moderator',
      });

      const response = await comment(target.token);
      expect(response.status).toBeLessThan(300);
    });

    it('refuses a plain user, a peer, oneself, and the system account', async () => {
      const { target, moderator, otherModerator } = await scene();

      await mute(target.token, otherModerator.id, '24h').expect(403);
      await mute(moderator.token, otherModerator.id, '24h').expect(403);
      await mute(moderator.token, moderator.id, '24h').expect(403);
      await mute(moderator.token, SYSTEM_USER.id, '24h').expect(404);
      await mute(moderator.token, target.id, '24h', '  ').expect(400);
      expect(await logActions()).toEqual([]);
    });

    it('applies a role removed during the session at the next request', async () => {
      const { target, moderator } = await scene();
      await testApp.drizzle.db
        .delete(userRoles)
        .where(eq(userRoles.userId, moderator.id));

      await mute(moderator.token, target.id, '24h').expect(403);
    });
  });

  describe('lifting (rule 10)', () => {
    it('refuses a peer of the issuer; a higher rank lifts it and the person can comment again', async () => {
      const { target, moderator, otherModerator, admin, comment } =
        await scene();
      const { id } = (await mute(moderator.token, target.id, '7d').expect(201))
        .body as {
        id: string;
      };
      const lift = (token: string) =>
        as(token).put(`/moderation/sanctions/${id}/lifted`, {
          reason: 'recours accepté',
        });

      await lift(otherModerator.token).expect(403);
      await lift(admin.token).expect(204);
      await lift(admin.token).expect(204);

      expect((await comment(target.token)).status).toBeLessThan(300);
      expect(await logActions()).toEqual(['user.muted', 'sanction.lifted']);
    });
  });

  describe('history', () => {
    it('shows the team a person’s sanctions with who issued and lifted them, within rank', async () => {
      const { target, moderator, otherModerator, admin } = await scene();
      const { id } = (await mute(moderator.token, target.id, '24h').expect(201))
        .body as {
        id: string;
      };
      await as(admin.token)
        .put(`/moderation/sanctions/${id}/lifted`, {})
        .expect(204);
      await as(moderator.token)
        .post(`/moderation/users/${target.id}/warnings`, { reason: 'Rappel' })
        .expect(201);

      const history = (
        await as(admin.token)
          .get(`/moderation/users/${target.id}/sanctions`)
          .expect(200)
      ).body as HistoryItem[];

      expect(history.map((item) => item.type)).toEqual(['warning', 'mute']);
      expect(history[1]).toMatchObject({
        inForce: false,
        issuedBy: { username: 'modo', role: 'moderator' },
        lifted: { reason: null },
      });
      await as(moderator.token)
        .get(`/moderation/users/${otherModerator.id}/sanctions`)
        .expect(403);
    });
  });

  describe('the "Modération" panel of /users/me', () => {
    it('lists the decisions on one’s own contents', async () => {
      const { target, moderator, parking } = await scene();
      const own = await testApp.factory
        .comment()
        .forParking(parking.id)
        .writtenBy(target.id)
        .create();
      await as(moderator.token)
        .put(`/moderation/comments/${own.id}/hidden`, { reason: 'spam' })
        .expect(204);

      const me = (await as(target.token).get('/users/me').expect(200))
        .body as MeBody;

      expect(me.moderation.decisions).toEqual([
        expect.objectContaining({
          kind: 'comment',
          state: 'hidden',
          reason: 'spam',
        }),
      ]);
    });
  });
});
