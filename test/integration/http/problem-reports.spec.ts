import request from 'supertest';
import { eq } from 'drizzle-orm';
import {
  contentReports,
  parkingPhotos,
  users,
} from '../../../src/infrastructure/orm/drizzle/schema';
import { createTestApp, TestApp } from '../support/http/create-test-app';

describe('Reporting a problem (HTTP integration)', () => {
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

  /** A parking by `author`, with one comment and one photo by `author`, and a reporter. */
  const scene = async () => {
    const author = await testApp.factory.user().create();
    const reporter = await testApp.factory.user().create();
    const parking = await testApp.factory.parking().addedBy(author.id).create();
    const comment = await testApp.factory
      .comment()
      .forParking(parking.id)
      .writtenBy(author.id)
      .create();
    await testApp.drizzle.db.insert(parkingPhotos).values({
      id: `photo-${parking.id}`,
      parkingId: parking.id,
      url: `https://example.com/${parking.id}.jpg`,
      addedById: author.id,
    });
    return {
      author,
      reporter,
      parking,
      comment,
      photoId: `photo-${parking.id}`,
      reporterToken: await testApp.tokenFor(reporter.id),
      authorToken: await testApp.tokenFor(author.id),
    };
  };

  const post = (token: string, path: string, body: object) =>
    request(testApp.server)
      .post(path)
      .set('Authorization', `Bearer ${token}`)
      .send(body);

  const reports = () => testApp.drizzle.db.select().from(contentReports);

  describe('reporting', () => {
    it('files a pending report on a parking, with its reason and details', async () => {
      const { parking, reporter, reporterToken } = await scene();

      await post(reporterToken, `/parkings/${parking.id}/problem-reports`, {
        reason: 'paying',
        details: 'Horodateur installé',
      }).expect(204);

      const [report] = await reports();
      expect(report).toMatchObject({
        reporterId: reporter.id,
        parkingId: parking.id,
        commentId: null,
        photoId: null,
        reason: 'paying',
        details: 'Horodateur installé',
        status: 'pending',
      });
    });

    it('files a report on a comment and on a photo', async () => {
      const { parking, comment, photoId, reporterToken } = await scene();

      await post(
        reporterToken,
        `/parkings/${parking.id}/comments/${comment.id}/problem-reports`,
        { reason: 'inappropriate' },
      ).expect(204);
      await post(
        reporterToken,
        `/parkings/${parking.id}/photos/${photoId}/problem-reports`,
        { reason: 'personal_data' },
      ).expect(204);

      const stored = await reports();
      expect(stored.map((row) => row.commentId)).toContain(comment.id);
      expect(stored.map((row) => row.photoId)).toContain(photoId);
    });

    it('gives no points for reporting', async () => {
      const { parking, reporter, reporterToken } = await scene();

      await post(reporterToken, `/parkings/${parking.id}/problem-reports`, {
        reason: 'paying',
      }).expect(204);

      const [row] = await testApp.drizzle.db
        .select()
        .from(users)
        .where(eq(users.id, reporter.id));
      expect(row.points).toBe(0);
    });

    it('refuses an anonymous request', async () => {
      const { parking } = await scene();

      await request(testApp.server)
        .post(`/parkings/${parking.id}/problem-reports`)
        .send({ reason: 'paying' })
        .expect(401);
    });
  });

  describe('refusals', () => {
    it('refuses reporting your own parking or comment', async () => {
      const { parking, comment, authorToken } = await scene();

      const response = await post(
        authorToken,
        `/parkings/${parking.id}/problem-reports`,
        { reason: 'paying' },
      ).expect(403);
      await post(
        authorToken,
        `/parkings/${parking.id}/comments/${comment.id}/problem-reports`,
        { reason: 'spam' },
      ).expect(403);

      expect((response.body as { error: string }).error).toBe(
        'CannotReportOwnContentException',
      );
      expect(await reports()).toEqual([]);
    });

    it('answers not found for an unknown parking, comment or photo', async () => {
      const { parking, reporterToken } = await scene();

      await post(reporterToken, '/parkings/nope/problem-reports', {
        reason: 'paying',
      }).expect(404);
      await post(
        reporterToken,
        `/parkings/${parking.id}/comments/nope/problem-reports`,
        { reason: 'spam' },
      ).expect(404);
      await post(
        reporterToken,
        `/parkings/${parking.id}/photos/nope/problem-reports`,
        { reason: 'spam' },
      ).expect(404);
    });

    it('answers not found for a comment reached through another parking', async () => {
      const { comment, reporterToken } = await scene();
      const otherParking = await testApp.factory.parking().create();

      await post(
        reporterToken,
        `/parkings/${otherParking.id}/comments/${comment.id}/problem-reports`,
        { reason: 'spam' },
      ).expect(404);
    });

    it('refuses a reason that does not fit the target', async () => {
      const { parking, comment, reporterToken } = await scene();

      await post(reporterToken, `/parkings/${parking.id}/problem-reports`, {
        reason: 'spam',
      }).expect(400);
      await post(
        reporterToken,
        `/parkings/${parking.id}/comments/${comment.id}/problem-reports`,
        { reason: 'paying' },
      ).expect(400);
    });

    it('requires details for "other", and refuses more than 300 characters', async () => {
      const { parking, reporterToken } = await scene();
      const path = `/parkings/${parking.id}/problem-reports`;

      await post(reporterToken, path, { reason: 'other' }).expect(400);
      await post(reporterToken, path, {
        reason: 'paying',
        details: 'a'.repeat(301),
      }).expect(400);
      await post(reporterToken, path, {
        reason: 'other',
        details: 'Barrière fermée la nuit',
      }).expect(204);
    });

    it('refuses an unknown field', async () => {
      const { parking, reporterToken } = await scene();

      await post(reporterToken, `/parkings/${parking.id}/problem-reports`, {
        reason: 'paying',
        status: 'actioned',
      }).expect(400);
    });

    it('refuses a second report while the first is pending, accepts it once handled', async () => {
      const { parking, reporterToken } = await scene();
      const path = `/parkings/${parking.id}/problem-reports`;
      await post(reporterToken, path, { reason: 'paying' }).expect(204);

      await post(reporterToken, path, { reason: 'dangerous' }).expect(409);

      await testApp.drizzle.db
        .update(contentReports)
        .set({ status: 'dismissed' });
      await post(reporterToken, path, { reason: 'paying' }).expect(204);
    });

    it('limits a client to 10 reports a minute', async () => {
      const reporter = await testApp.factory.user().create();
      const token = await testApp.tokenFor(reporter.id);
      const parkings: { id: string }[] = [];
      for (let i = 0; i < 11; i += 1) {
        parkings.push(await testApp.factory.parking().create());
      }

      for (const parking of parkings.slice(0, 10)) {
        await post(token, `/parkings/${parking.id}/problem-reports`, {
          reason: 'paying',
        }).expect(204);
      }
      await post(token, `/parkings/${parkings[10].id}/problem-reports`, {
        reason: 'paying',
      }).expect(429);
    });
  });

  describe('system report when a parking falls to -5', () => {
    const vote = async (parkingId: string, type: 'UPVOTE' | 'DOWNVOTE') => {
      const voter = await testApp.factory.user().create();
      await request(testApp.server)
        .post(`/parkings/${parkingId}/vote?type=${type}`)
        .set('Authorization', `Bearer ${await testApp.tokenFor(voter.id)}`)
        .expect(201);
      return voter;
    };

    const downvotedTimes = async (parkingId: string, times: number) => {
      for (let i = 0; i < times; i += 1) {
        await testApp.factory
          .vote()
          .forParking(parkingId)
          .withType('DOWNVOTE')
          .create();
      }
    };

    const systemReports = async () =>
      (await reports()).filter(
        (row) => row.reporterId === 'system-placegratos',
      );

    it('files one system report when a vote takes the parking from -4 to -5', async () => {
      const parking = await testApp.factory.parking().create();
      await downvotedTimes(parking.id, 4);

      await vote(parking.id, 'DOWNVOTE');

      const [report] = await systemReports();
      expect(report).toMatchObject({
        parkingId: parking.id,
        reason: 'downvoted',
        status: 'pending',
      });
    });

    it('does not file another one on later downvotes', async () => {
      const parking = await testApp.factory.parking().create();
      await downvotedTimes(parking.id, 4);

      await vote(parking.id, 'DOWNVOTE');
      await vote(parking.id, 'DOWNVOTE');

      expect(await systemReports()).toHaveLength(1);
    });

    it('does not come back after a moderator handled it, without a new crossing', async () => {
      const parking = await testApp.factory.parking().create();
      await downvotedTimes(parking.id, 4);
      await vote(parking.id, 'DOWNVOTE');
      await testApp.drizzle.db
        .update(contentReports)
        .set({ status: 'dismissed' });

      await vote(parking.id, 'DOWNVOTE');

      expect(await systemReports()).toHaveLength(1);
    });

    it('also files it when cancelling an upvote takes the parking to -5', async () => {
      const parking = await testApp.factory.parking().create();
      const upvoter = await vote(parking.id, 'UPVOTE');
      await downvotedTimes(parking.id, 5);

      await request(testApp.server)
        .delete(`/parkings/${parking.id}/vote`)
        .set('Authorization', `Bearer ${await testApp.tokenFor(upvoter.id)}`)
        .expect((response) => {
          expect(response.status).toBeLessThan(300);
        });

      expect(await systemReports()).toHaveLength(1);
    });

    it('files it once when simultaneous downvotes take the parking to -5 together', async () => {
      // At -2, three downvotes at the same time: without the lock on the parking, each one could
      // read -2 before and -3 after (the others not committed yet) and the crossing would be missed.
      const parking = await testApp.factory.parking().create();
      await downvotedTimes(parking.id, 2);

      const tokens = await Promise.all(
        [1, 2, 3].map(async () =>
          testApp.tokenFor((await testApp.factory.user().create()).id),
        ),
      );

      // Voters and tokens ready first, so the three requests really start together.
      await Promise.all(
        tokens.map((token) =>
          request(testApp.server)
            .post(`/parkings/${parking.id}/vote?type=DOWNVOTE`)
            .set('Authorization', `Bearer ${token}`)
            .expect(201),
        ),
      );

      expect(await systemReports()).toHaveLength(1);
    });

    it('hides nothing by itself', async () => {
      const parking = await testApp.factory.parking().create();
      await downvotedTimes(parking.id, 4);

      await vote(parking.id, 'DOWNVOTE');

      const someone = await testApp.factory.user().create();
      await request(testApp.server)
        .get(`/parkings/${parking.id}`)
        .set('Authorization', `Bearer ${await testApp.tokenFor(someone.id)}`)
        .expect(200);
    });
  });
});
