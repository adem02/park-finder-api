import request from 'supertest';
import {
  contentReports,
  parkingPhotos,
  sanctions,
} from '../../../src/infrastructure/orm/drizzle/schema';
import type { StoredRole } from '../../../src/domain/types/role.types';
import { createTestApp, TestApp } from '../support/http/create-test-app';

interface Item {
  kind: string;
  id: string;
  author: { username: string; role: string };
  decision: {
    state: string;
    decidedBy: { username: string | null; role: string };
  } | null;
  pendingReports: { reporter: { username: string } }[];
  canModerate: boolean;
  canUndo: boolean;
  canSanctionAuthor: boolean;
}
interface OverviewBody {
  parking: Item;
  comments: Item[];
  photos: Item[];
}
interface MuteBody {
  person: { username: string };
  canLift: boolean;
}

describe('Moderation overview and active mutes (HTTP integration)', () => {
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
    if (role)
      await testApp.factory.userRole().forUser(user.id).withRole(role).create();
    return { id: user.id, token: await testApp.tokenFor(user.id) };
  };

  const get = (token: string, path: string) =>
    request(testApp.server).get(path).set('Authorization', `Bearer ${token}`);

  /** A parking by a user with a reported comment by a user, a comment by a moderator, a photo. */
  const scene = async () => {
    const author = await member(null, 'auteur');
    const reporter = await member(null, 'voisin');
    const moderator = await member('moderator', 'modo');
    const peer = await member('moderator', 'modo2');
    const admin = await member('admin', 'chef');
    const parking = await testApp.factory.parking().addedBy(author.id).create();
    const userComment = await testApp.factory
      .comment()
      .forParking(parking.id)
      .writtenBy(author.id)
      .create();
    const peerComment = await testApp.factory
      .comment()
      .forParking(parking.id)
      .writtenBy(peer.id)
      .create();
    await testApp.drizzle.db.insert(parkingPhotos).values({
      id: 'photo-1',
      parkingId: parking.id,
      url: 'https://cdn.test/a.jpg',
      addedById: author.id,
    });
    await testApp.drizzle.db.insert(contentReports).values([
      {
        id: 'r1',
        reporterId: reporter.id,
        parkingId: parking.id,
        commentId: userComment.id,
        reason: 'spam',
      },
      {
        id: 'r2',
        reporterId: reporter.id,
        parkingId: parking.id,
        commentId: peerComment.id,
        reason: 'spam',
      },
    ]);
    return {
      author,
      moderator,
      peer,
      admin,
      parking,
      userComment,
      peerComment,
    };
  };

  describe('GET /moderation/parkings/:id', () => {
    it('tells a moderator what is reported and what he may do, content by content', async () => {
      const { moderator, parking, userComment, peerComment } = await scene();

      const body = (
        await get(moderator.token, `/moderation/parkings/${parking.id}`).expect(
          200,
        )
      ).body as OverviewBody;

      const byId = new Map(body.comments.map((item) => [item.id, item]));
      expect(byId.get(userComment.id)).toMatchObject({
        author: { username: 'auteur', role: 'user' },
        canModerate: true,
        canSanctionAuthor: true,
        pendingReports: [{ reporter: { username: 'voisin' } }],
      });
      expect(byId.get(peerComment.id)).toMatchObject({
        author: { role: 'moderator' },
        canModerate: false,
        canSanctionAuthor: false,
        pendingReports: [],
      });
      expect(body.parking).toMatchObject({
        kind: 'parking',
        canModerate: true,
      });
      expect(body.photos).toEqual([
        expect.objectContaining({ id: 'photo-1', canModerate: true }),
      ]);
    });

    it('shows a hidden comment with who hid it, and who may restore it (rule 10)', async () => {
      const { moderator, peer, admin, parking, userComment } = await scene();
      await request(testApp.server)
        .put(`/moderation/comments/${userComment.id}/hidden`)
        .set('Authorization', `Bearer ${moderator.token}`)
        .send({ reason: 'spam' })
        .expect(204);

      const viewOf = async (token: string) =>
        (
          (await get(token, `/moderation/parkings/${parking.id}`).expect(200))
            .body as OverviewBody
        ).comments.find((item) => item.id === userComment.id);

      expect(await viewOf(moderator.token)).toMatchObject({
        decision: {
          state: 'hidden',
          decidedBy: { username: 'modo', role: 'moderator' },
        },
        canUndo: true,
      });
      expect((await viewOf(peer.token))?.canUndo).toBe(false);
      expect((await viewOf(admin.token))?.canUndo).toBe(true);
    });

    it('refuses a plain user, and answers 404 for an unknown parking', async () => {
      const { author, admin } = await scene();

      await get(author.token, '/moderation/parkings/anything').expect(403);
      await get(admin.token, '/moderation/parkings/unknown').expect(404);
    });
  });

  describe('GET /moderation/sanctions', () => {
    it('lists mutes in force within rank, with who may lift them', async () => {
      const { author, moderator, peer, admin } = await scene();
      const mute = (
        id: string,
        userId: string,
        issuer: { id: string },
        issuedByRole: StoredRole,
        endsInHours: number | null,
      ) => ({
        id,
        userId,
        type: 'mute' as const,
        reason: 'x',
        startsAt: new Date(Date.now() - 48 * 3_600_000),
        endsAt:
          endsInHours === null
            ? null
            : new Date(Date.now() + endsInHours * 3_600_000),
        issuedById: issuer.id,
        issuedByRole,
      });
      await testApp.drizzle.db
        .insert(sanctions)
        .values([
          mute('on-user', author.id, moderator, 'moderator', 24),
          mute('on-peer', peer.id, admin, 'admin', null),
          mute('expired', author.id, moderator, 'moderator', -1),
        ]);

      const forModerator = (
        await get(moderator.token, '/moderation/sanctions').expect(200)
      ).body as MuteBody[];
      const forAdmin = (
        await get(admin.token, '/moderation/sanctions').expect(200)
      ).body as MuteBody[];

      expect(forModerator).toEqual([
        expect.objectContaining({
          person: expect.objectContaining({ username: 'auteur' }) as unknown,
          canLift: true,
        }),
      ]);
      expect(forAdmin.map((item) => item.person.username)).toEqual([
        'auteur',
        'modo2',
      ]);
      await get(author.token, '/moderation/sanctions').expect(403);
    });
  });
});
