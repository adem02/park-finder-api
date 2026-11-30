import request from 'supertest';
import { eq } from 'drizzle-orm';
import {
  contentReports,
  moderationLog,
  parkingPhotos,
  parkings,
  userRoles,
} from '../../../src/infrastructure/orm/drizzle/schema';
import type { StoredRole } from '../../../src/domain/types/role.types';
import { createTestApp, TestApp } from '../support/http/create-test-app';

interface CommentBody {
  id: string;
  content: string;
  moderation: { reason: string; note: string | null } | null;
}
interface DetailsBody {
  photos: string[];
  photoItems: { id: string; url: string; moderation: unknown }[];
  recentComments: CommentBody[];
}

describe('Hiding and restoring comments and photos (HTTP integration)', () => {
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
    put: (path: string, body: object) =>
      request(testApp.server)
        .put(path)
        .set('Authorization', `Bearer ${token}`)
        .send(body),
    delete: (path: string, body: object = {}) =>
      request(testApp.server)
        .delete(path)
        .set('Authorization', `Bearer ${token}`)
        .send(body),
    post: (path: string, body: object) =>
      request(testApp.server)
        .post(path)
        .set('Authorization', `Bearer ${token}`)
        .send(body),
  });

  const logActions = async () =>
    (await testApp.drizzle.db.select().from(moderationLog)).map(
      (row) => row.action,
    );

  /** A parking with one comment by a plain user (reported once), and the people around it. */
  const scene = async () => {
    const author = await member(null, 'auteur');
    const passerby = await member(null, 'passant');
    const moderator = await member('moderator', 'modo');
    const otherModerator = await member('moderator', 'modo2');
    const admin = await member('admin', 'chef');
    const parking = await testApp.factory.parking().create();
    const comment = await testApp.factory
      .comment()
      .forParking(parking.id)
      .writtenBy(author.id)
      .withContent('Allez chez Garage Dupont !')
      .create();
    await testApp.drizzle.db.insert(contentReports).values({
      id: 'report-1',
      reporterId: passerby.id,
      parkingId: parking.id,
      commentId: comment.id,
      reason: 'spam',
    });
    return {
      author,
      passerby,
      moderator,
      otherModerator,
      admin,
      parking,
      comment,
    };
  };

  const commentsSeenBy = async (token: string, parkingId: string) =>
    (
      (await as(token).get(`/parkings/${parkingId}/comments`).expect(200))
        .body as {
        items: CommentBody[];
      }
    ).items;

  describe('hiding a comment', () => {
    it('hides it from the public, keeps it for its author (with the reason) and the team', async () => {
      const { author, passerby, moderator, admin, parking, comment } =
        await scene();

      await as(moderator.token)
        .put(`/moderation/comments/${comment.id}/hidden`, {
          reason: 'spam',
          note: 'Publicité pour un garage',
        })
        .expect(204);

      expect(await commentsSeenBy(passerby.token, parking.id)).toEqual([]);
      const details = (
        await as(passerby.token).get(`/parkings/${parking.id}`).expect(200)
      ).body as DetailsBody;
      expect(details.recentComments).toEqual([]);

      const [own] = await commentsSeenBy(author.token, parking.id);
      expect(own).toMatchObject({
        id: comment.id,
        moderation: { reason: 'spam', note: 'Publicité pour un garage' },
      });
      const [seenByTeam] = await commentsSeenBy(admin.token, parking.id);
      expect(seenByTeam.moderation?.reason).toBe('spam');
    });

    it('closes the pending reports and logs the decision, in one go', async () => {
      const { moderator, comment } = await scene();

      await as(moderator.token)
        .put(`/moderation/comments/${comment.id}/hidden`, { reason: 'spam' })
        .expect(204);

      const [report] = await testApp.drizzle.db
        .select()
        .from(contentReports)
        .where(eq(contentReports.id, 'report-1'));
      expect(report).toMatchObject({
        status: 'actioned',
        handledById: moderator.id,
      });
      const [entry] = await testApp.drizzle.db.select().from(moderationLog);
      expect(entry).toMatchObject({
        actor: moderator.id,
        action: 'comment.hidden',
        targetId: comment.id,
        metadata: expect.objectContaining({
          reasonCode: 'spam',
          closedReports: '1',
        }) as unknown,
      });
      const queue = (
        await as(moderator.token).get('/moderation/reports').expect(200)
      ).body as { items: unknown[] };
      expect(queue.items).toEqual([]);
    });

    it('is idempotent: hiding twice logs once', async () => {
      const { moderator, comment } = await scene();
      const path = `/moderation/comments/${comment.id}/hidden`;

      await as(moderator.token).put(path, { reason: 'spam' }).expect(204);
      await as(moderator.token)
        .put(path, { reason: 'inappropriate' })
        .expect(204);

      expect(await logActions()).toEqual(['comment.hidden']);
    });

    it('makes a hidden comment impossible to report (404)', async () => {
      const { moderator, passerby, parking, comment } = await scene();
      await as(moderator.token)
        .put(`/moderation/comments/${comment.id}/hidden`, { reason: 'spam' })
        .expect(204);

      await as(passerby.token)
        .post(
          `/parkings/${parking.id}/comments/${comment.id}/problem-reports`,
          {
            reason: 'inappropriate',
          },
        )
        .expect(404);
    });

    it('refuses a plain user, a peer’s comment, one’s own, and a bad reason', async () => {
      const { passerby, moderator, otherModerator, parking, comment } =
        await scene();
      const peerComment = await testApp.factory
        .comment()
        .forParking(parking.id)
        .writtenBy(otherModerator.id)
        .create();
      const ownComment = await testApp.factory
        .comment()
        .forParking(parking.id)
        .writtenBy(moderator.id)
        .create();

      await as(passerby.token)
        .put(`/moderation/comments/${comment.id}/hidden`, { reason: 'spam' })
        .expect(403);
      await as(moderator.token)
        .put(`/moderation/comments/${peerComment.id}/hidden`, {
          reason: 'spam',
        })
        .expect(403);
      await as(moderator.token)
        .put(`/moderation/comments/${ownComment.id}/hidden`, { reason: 'spam' })
        .expect(403);
      await as(moderator.token)
        .put(`/moderation/comments/${comment.id}/hidden`, { reason: 'paying' })
        .expect(400);
      await as(moderator.token)
        .put(`/moderation/comments/${comment.id}/hidden`, { reason: 'other' })
        .expect(400);
      await as(moderator.token)
        .put('/moderation/comments/unknown/hidden', { reason: 'spam' })
        .expect(404);
      expect(await logActions()).toEqual([]);
    });

    it('applies a role removed during the session at the next request', async () => {
      const { moderator, comment } = await scene();
      await testApp.drizzle.db
        .delete(userRoles)
        .where(eq(userRoles.userId, moderator.id));

      await as(moderator.token)
        .put(`/moderation/comments/${comment.id}/hidden`, { reason: 'spam' })
        .expect(403);
    });
  });

  describe('restoring a comment (rule 10)', () => {
    it('lets a higher rank restore it, not a peer of the decision’s author', async () => {
      const { moderator, otherModerator, admin, passerby, parking, comment } =
        await scene();
      const path = `/moderation/comments/${comment.id}/hidden`;
      await as(moderator.token).put(path, { reason: 'spam' }).expect(204);

      await as(otherModerator.token).delete(path).expect(403);
      await as(admin.token)
        .delete(path, { reason: 'Pas de publicité' })
        .expect(204);

      expect(await commentsSeenBy(passerby.token, parking.id)).toHaveLength(1);
      expect(await logActions()).toEqual([
        'comment.hidden',
        'comment.restored',
      ]);
    });

    it('judges by the rank the decision’s author had then, even after losing it', async () => {
      const { moderator, otherModerator, admin, comment } = await scene();
      const path = `/moderation/comments/${comment.id}/hidden`;
      await as(moderator.token).put(path, { reason: 'spam' }).expect(204);
      await testApp.drizzle.db
        .delete(userRoles)
        .where(eq(userRoles.userId, moderator.id));

      await as(otherModerator.token).delete(path).expect(403);
      await as(admin.token).delete(path).expect(204);
    });

    it('lets the decision’s author restore it, and changes nothing on a visible comment', async () => {
      const { moderator, comment } = await scene();
      const path = `/moderation/comments/${comment.id}/hidden`;
      await as(moderator.token).put(path, { reason: 'spam' }).expect(204);

      await as(moderator.token).delete(path).expect(204);
      await as(moderator.token).delete(path).expect(204);

      expect(await logActions()).toEqual([
        'comment.hidden',
        'comment.restored',
      ]);
    });
  });

  describe('photos', () => {
    const photoScene = async (urls: string[]) => {
      const author = await member(null, 'photographe');
      const passerby = await member(null, 'passant');
      const moderator = await member('moderator', 'modo');
      const parking = await testApp.factory.parking().create();
      for (const [index, url] of urls.entries()) {
        await testApp.drizzle.db.insert(parkingPhotos).values({
          id: `photo-${index + 1}`,
          parkingId: parking.id,
          url,
          addedById: author.id,
        });
      }
      await testApp.drizzle.db
        .update(parkings)
        .set({ photos: urls })
        .where(eq(parkings.id, parking.id));
      return { author, passerby, moderator, parking };
    };

    const detailsFor = async (token: string, parkingId: string) =>
      (await as(token).get(`/parkings/${parkingId}`).expect(200))
        .body as DetailsBody;

    it('takes a hidden photo off the parking for the public; its author still sees it', async () => {
      const { author, passerby, moderator, parking } = await photoScene([
        'https://cdn.test/a.jpg',
        'https://cdn.test/b.jpg',
      ]);

      await as(moderator.token)
        .put('/moderation/photos/photo-1/hidden', { reason: 'personal_data' })
        .expect(204);

      const publicView = await detailsFor(passerby.token, parking.id);
      expect(publicView.photos).toEqual(['https://cdn.test/b.jpg']);
      expect(publicView.photoItems.map((photo) => photo.id)).toEqual([
        'photo-2',
      ]);
      const authorView = await detailsFor(author.token, parking.id);
      expect(authorView.photos).toEqual(['https://cdn.test/b.jpg']);
      expect(authorView.photoItems).toContainEqual(
        expect.objectContaining({
          id: 'photo-1',
          moderation: { reason: 'personal_data', note: null },
        }),
      );
    });

    it('puts it back on restore, unless the parking already shows 3 (409)', async () => {
      const { author, moderator, parking } = await photoScene([
        'https://cdn.test/a.jpg',
        'https://cdn.test/b.jpg',
      ]);
      await as(moderator.token)
        .put('/moderation/photos/photo-1/hidden', { reason: 'spam' })
        .expect(204);
      await as(moderator.token)
        .delete('/moderation/photos/photo-1/hidden')
        .expect(204);
      expect((await detailsFor(author.token, parking.id)).photos).toHaveLength(
        2,
      );

      await as(moderator.token)
        .put('/moderation/photos/photo-1/hidden', { reason: 'spam' })
        .expect(204);
      for (const url of ['https://cdn.test/c.jpg', 'https://cdn.test/d.jpg']) {
        await testApp.drizzle.db.insert(parkingPhotos).values({
          id: url,
          parkingId: parking.id,
          url,
          addedById: author.id,
        });
      }
      await testApp.drizzle.db
        .update(parkings)
        .set({
          photos: [
            'https://cdn.test/b.jpg',
            'https://cdn.test/c.jpg',
            'https://cdn.test/d.jpg',
          ],
        })
        .where(eq(parkings.id, parking.id));

      await as(moderator.token)
        .delete('/moderation/photos/photo-1/hidden')
        .expect(409);
    });
  });
});
