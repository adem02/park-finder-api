import request from 'supertest';
import { eq } from 'drizzle-orm';
import {
  contentReports,
  moderationLog,
  userRoles,
} from '../../../src/infrastructure/orm/drizzle/schema';
import type { StoredRole } from '../../../src/domain/types/role.types';
import { createTestApp, TestApp } from '../support/http/create-test-app';

interface QueueBody {
  items: {
    target: { kind: string; parkingId: string; commentId: string | null };
    author: { id: string; role: string };
    access: 'actionable' | 'read_only';
    pendingCount: number;
    reports: {
      id: string;
      reporter: { username: string; isSystem: boolean };
    }[];
  }[];
  nextCursor: string | null;
}

describe('Moderation queue (HTTP integration)', () => {
  let testApp: TestApp;
  let sequence = 0;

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
    const user = await testApp.factory
      .user()
      .withUsername(username)
      .withEmail(`${username}@secret.test`)
      .create();
    if (role) {
      await testApp.factory.userRole().forUser(user.id).withRole(role).create();
    }
    return { id: user.id, token: await testApp.tokenFor(user.id) };
  };

  const report = async (input: {
    reporterId: string;
    parkingId: string;
    commentId?: string;
    minutesAgo: number;
  }) => {
    const id = `report-${(sequence += 1)}`;
    await testApp.drizzle.db.insert(contentReports).values({
      id,
      reporterId: input.reporterId,
      parkingId: input.parkingId,
      commentId: input.commentId ?? null,
      reason: input.commentId ? 'spam' : 'paying',
      createdAt: new Date(Date.now() - input.minutesAgo * 60 * 1000),
    });
    return id;
  };

  const queueOf = async (token: string, query = '') => {
    const response = await request(testApp.server)
      .get(`/moderation/reports${query}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    return response.body as QueueBody;
  };

  const dismiss = (token: string, body: object) =>
    request(testApp.server)
      .post('/moderation/reports/dismissals')
      .set('Authorization', `Bearer ${token}`)
      .send(body);

  /**
   * A team and a reporter; reported: a parking by a plain user, a comment by the moderator, a
   * comment by the admin, a parking by the super-admin.
   */
  const scene = async () => {
    const reporter = await member(null, 'voisin');
    const author = await member(null, 'auteur');
    const moderator = await member('moderator', 'modo');
    const admin = await member('admin', 'chef');
    const superAdmin = await member('super_admin', 'patron');
    const userParking = await testApp.factory
      .parking()
      .addedBy(author.id)
      .create();
    const modoComment = await testApp.factory
      .comment()
      .forParking(userParking.id)
      .writtenBy(moderator.id)
      .create();
    const adminComment = await testApp.factory
      .comment()
      .forParking(userParking.id)
      .writtenBy(admin.id)
      .create();
    const superAdminParking = await testApp.factory
      .parking()
      .addedBy(superAdmin.id)
      .create();

    const onUserParking = await report({
      reporterId: reporter.id,
      parkingId: userParking.id,
      minutesAgo: 40,
    });
    const onModoComment = await report({
      reporterId: reporter.id,
      parkingId: userParking.id,
      commentId: modoComment.id,
      minutesAgo: 30,
    });
    await report({
      reporterId: reporter.id,
      parkingId: userParking.id,
      commentId: adminComment.id,
      minutesAgo: 20,
    });
    const onSuperAdminParking = await report({
      reporterId: reporter.id,
      parkingId: superAdminParking.id,
      minutesAgo: 10,
    });

    return {
      reporter,
      moderator,
      admin,
      superAdmin,
      userParking,
      modoComment,
      onUserParking,
      onModoComment,
      onSuperAdminParking,
    };
  };

  describe('access', () => {
    it('refuses an anonymous request and a plain user', async () => {
      const user = await member(null, 'quidam');

      await request(testApp.server).get('/moderation/reports').expect(401);
      await request(testApp.server)
        .get('/moderation/reports')
        .set('Authorization', `Bearer ${user.token}`)
        .expect(403);
      await dismiss(user.token, { reportIds: ['x'] }).expect(403);
    });

    it('applies a role removed during the session at the next request', async () => {
      const { moderator } = await scene();
      await queueOf(moderator.token);

      await testApp.drizzle.db
        .delete(userRoles)
        .where(eq(userRoles.userId, moderator.id));

      await request(testApp.server)
        .get('/moderation/reports')
        .set('Authorization', `Bearer ${moderator.token}`)
        .expect(403);
    });
  });

  describe('who sees what (rank)', () => {
    it('shows a moderator only content by plain users, oldest first', async () => {
      const { moderator, userParking } = await scene();

      const { items } = await queueOf(moderator.token);

      expect(items.map((item) => item.target.parkingId)).toEqual([
        userParking.id,
      ]);
      expect(items[0]).toMatchObject({
        target: { kind: 'parking' },
        access: 'actionable',
        pendingCount: 1,
      });
    });

    it('shows an admin content by users and moderators, not by admins', async () => {
      const { admin, modoComment } = await scene();

      const { items } = await queueOf(admin.token);

      expect(items.map((item) => item.target.kind)).toEqual([
        'parking',
        'comment',
      ]);
      expect(items[1].target.commentId).toBe(modoComment.id);
      expect(items[1].author.role).toBe('moderator');
    });

    it('shows a super-admin everything, a super-admin’s content read-only', async () => {
      const { superAdmin } = await scene();

      const { items } = await queueOf(superAdmin.token);

      expect(items.map((item) => item.access)).toEqual([
        'actionable',
        'actionable',
        'actionable',
        'read_only',
      ]);
    });

    it('shows the reporter’s pseudonym, never an email', async () => {
      const { moderator } = await scene();

      const response = await request(testApp.server)
        .get('/moderation/reports')
        .set('Authorization', `Bearer ${moderator.token}`)
        .expect(200);

      const { items } = response.body as QueueBody;
      expect(items[0].reports[0].reporter).toMatchObject({
        username: 'voisin',
        isSystem: false,
      });
      expect(JSON.stringify(response.body)).not.toContain('@secret.test');
    });

    it('counts in /users/me what the person may decide on, null for a plain user', async () => {
      const { moderator, admin, superAdmin, reporter } = await scene();
      const pendingOf = async (token: string) =>
        (
          (
            await request(testApp.server)
              .get('/users/me')
              .set('Authorization', `Bearer ${token}`)
              .expect(200)
          ).body as { pendingReports: number | null }
        ).pendingReports;

      expect(await pendingOf(reporter.token)).toBeNull();
      expect(await pendingOf(moderator.token)).toBe(1);
      expect(await pendingOf(admin.token)).toBe(2);
      expect(await pendingOf(superAdmin.token)).toBe(3);
    });

    it('pages the queue, and refuses a forged cursor', async () => {
      const { superAdmin } = await scene();

      const first = await queueOf(superAdmin.token, '?limit=3');
      const second = await queueOf(
        superAdmin.token,
        `?limit=3&cursor=${first.nextCursor ?? ''}`,
      );

      expect(first.items).toHaveLength(3);
      expect(second.items).toHaveLength(1);
      expect(second.nextCursor).toBeNull();
      await request(testApp.server)
        .get('/moderation/reports?cursor=not-a-cursor')
        .set('Authorization', `Bearer ${superAdmin.token}`)
        .expect(400);
    });
  });

  describe('classer sans suite', () => {
    it('closes the reports, writes the log, and the content leaves the queue', async () => {
      const { moderator, onUserParking, userParking } = await scene();

      await dismiss(moderator.token, {
        reportIds: [onUserParking],
        reason: 'Toujours gratuit, vérifié sur place',
      }).expect(204);

      const [row] = await testApp.drizzle.db
        .select()
        .from(contentReports)
        .where(eq(contentReports.id, onUserParking));
      expect(row).toMatchObject({
        status: 'dismissed',
        handledById: moderator.id,
      });
      const [entry] = await testApp.drizzle.db.select().from(moderationLog);
      expect(entry).toMatchObject({
        actor: moderator.id,
        actorRole: 'moderator',
        action: 'reports.dismissed',
        targetType: 'parking',
        targetId: userParking.id,
        reason: 'Toujours gratuit, vérifié sur place',
      });
      expect((await queueOf(moderator.token)).items).toEqual([]);
    });

    it('answers 409 to the second of two moderators, and logs once', async () => {
      const { moderator, onUserParking } = await scene();
      const colleague = await member('moderator', 'collegue');

      await dismiss(moderator.token, { reportIds: [onUserParking] }).expect(
        204,
      );
      await dismiss(colleague.token, { reportIds: [onUserParking] }).expect(
        409,
      );

      expect(
        await testApp.drizzle.db.select().from(moderationLog),
      ).toHaveLength(1);
    });

    it('leaves pending a report filed after the moderator looked: the content comes back', async () => {
      const { moderator, onUserParking, userParking } = await scene();
      const late = await member(null, 'retardataire');
      await queueOf(moderator.token);
      const lateReport = await report({
        reporterId: late.id,
        parkingId: userParking.id,
        minutesAgo: 1,
      });

      await dismiss(moderator.token, { reportIds: [onUserParking] }).expect(
        204,
      );

      const { items } = await queueOf(moderator.token);
      expect(items).toHaveLength(1);
      expect(items[0].reports.map((r) => r.id)).toEqual([lateReport]);
    });

    it('refuses a moderator on a peer’s content, and a super-admin on a super-admin’s', async () => {
      const { moderator, superAdmin, onModoComment, onSuperAdminParking } =
        await scene();
      const otherSuperAdmin = await member('super_admin', 'patron2');

      await dismiss(moderator.token, { reportIds: [onModoComment] }).expect(
        403,
      );
      await dismiss(otherSuperAdmin.token, {
        reportIds: [onSuperAdminParking],
      }).expect(403);
      await dismiss(superAdmin.token, {
        reportIds: [onSuperAdminParking],
      }).expect(403);
    });

    it('refuses reports of two contents, unknown reports, and a bad body', async () => {
      const { admin, onUserParking, onModoComment } = await scene();

      await dismiss(admin.token, {
        reportIds: [onUserParking, onModoComment],
      }).expect(400);
      await dismiss(admin.token, { reportIds: ['unknown'] }).expect(404);
      await dismiss(admin.token, { reportIds: [] }).expect(400);
      await dismiss(admin.token, {
        reportIds: [onUserParking, onUserParking],
      }).expect(400);
      await dismiss(admin.token, {
        reportIds: [onUserParking],
        extra: true,
      }).expect(400);
    });
  });
});
