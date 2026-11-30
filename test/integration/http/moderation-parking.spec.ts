import request from 'supertest';
import { eq } from 'drizzle-orm';
import {
  contentReports,
  moderationLog,
} from '../../../src/infrastructure/orm/drizzle/schema';
import { SYSTEM_USER } from '../../../src/domain/constants/user.constants';
import type { StoredRole } from '../../../src/domain/types/role.types';
import { createTestApp, TestApp } from '../support/http/create-test-app';

interface DetailsBody {
  verification: { reason: string; note: string | null; since: string } | null;
}
interface NearbyBody {
  parkings: { id: string; toVerify: boolean }[];
}

/** Where the parking builder puts parkings by default (Reims city centre). */
const NEAR = '?lat=49.2583&lng=4.0317&radius=500';

describe('Parking "à vérifier" (HTTP integration)', () => {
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
  });

  const flag = (parkingId: string) =>
    `/moderation/parkings/${parkingId}/to-verify`;

  const logActions = async () =>
    (await testApp.drizzle.db.select().from(moderationLog)).map(
      (row) => row.action,
    );

  /** A parking by a plain user, reported once on the parking and once on a comment. */
  const scene = async () => {
    const author = await member(null, 'auteur');
    const passerby = await member(null, 'passant');
    const moderator = await member('moderator', 'modo');
    const otherModerator = await member('moderator', 'modo2');
    const admin = await member('admin', 'chef');
    const parking = await testApp.factory.parking().addedBy(author.id).create();
    const comment = await testApp.factory
      .comment()
      .forParking(parking.id)
      .create();
    await testApp.drizzle.db.insert(contentReports).values([
      {
        id: 'on-parking',
        reporterId: passerby.id,
        parkingId: parking.id,
        reason: 'paying',
      },
      {
        id: 'on-comment',
        reporterId: passerby.id,
        parkingId: parking.id,
        commentId: comment.id,
        reason: 'spam',
      },
    ]);
    return { author, passerby, moderator, otherModerator, admin, parking };
  };

  it('shows everyone a banner with the reason and the public note; the parking stays listed', async () => {
    const { passerby, moderator, parking } = await scene();

    await as(moderator.token)
      .put(flag(parking.id), { reason: 'paying', note: 'Panneau payant posé' })
      .expect(204);

    const details = (
      await as(passerby.token).get(`/parkings/${parking.id}`).expect(200)
    ).body as DetailsBody;
    expect(details.verification).toMatchObject({
      reason: 'paying',
      note: 'Panneau payant posé',
    });
    const nearby = (
      await as(passerby.token).get(`/parkings${NEAR}`).expect(200)
    ).body as NearbyBody;
    expect(nearby.parkings).toContainEqual(
      expect.objectContaining({ id: parking.id, toVerify: true }),
    );
  });

  it('closes the parking’s pending reports (not its comments’) and logs the decision', async () => {
    const { moderator, parking } = await scene();

    await as(moderator.token)
      .put(flag(parking.id), { reason: 'paying' })
      .expect(204);

    const statusOf = async (id: string) =>
      (
        await testApp.drizzle.db
          .select({ status: contentReports.status })
          .from(contentReports)
          .where(eq(contentReports.id, id))
      )[0]?.status;
    expect(await statusOf('on-parking')).toBe('actioned');
    expect(await statusOf('on-comment')).toBe('pending');
    expect(await logActions()).toEqual(['parking.flagged']);
  });

  it('is idempotent, and a peer of the decision’s author cannot remove it, a higher rank can', async () => {
    const { passerby, moderator, otherModerator, admin, parking } =
      await scene();
    await as(moderator.token)
      .put(flag(parking.id), { reason: 'paying' })
      .expect(204);
    await as(moderator.token)
      .put(flag(parking.id), { reason: 'dangerous' })
      .expect(204);

    await as(otherModerator.token).delete(flag(parking.id)).expect(403);
    await as(admin.token)
      .delete(flag(parking.id), { reason: 'Vérifié sur place' })
      .expect(204);

    const details = (
      await as(passerby.token).get(`/parkings/${parking.id}`).expect(200)
    ).body as DetailsBody;
    expect(details.verification).toBeNull();
    expect(await logActions()).toEqual([
      'parking.flagged',
      'parking.unflagged',
    ]);
  });

  it('lets a moderator mark an imported parking (system account = plain user, rule 12)', async () => {
    const moderator = await member('moderator', 'modo');
    const imported = await testApp.factory
      .parking()
      .addedBy(SYSTEM_USER.id)
      .create();

    await as(moderator.token)
      .put(flag(imported.id), { reason: 'not_exists' })
      .expect(204);
  });

  it('refuses a plain user, an admin’s parking, one’s own, a comment reason, "other" without a note', async () => {
    const { passerby, moderator, admin, parking } = await scene();
    const adminParking = await testApp.factory
      .parking()
      .addedBy(admin.id)
      .create();
    const ownParking = await testApp.factory
      .parking()
      .addedBy(moderator.id)
      .create();

    await as(passerby.token)
      .put(flag(parking.id), { reason: 'paying' })
      .expect(403);
    await as(moderator.token)
      .put(flag(adminParking.id), { reason: 'paying' })
      .expect(403);
    await as(moderator.token)
      .put(flag(ownParking.id), { reason: 'paying' })
      .expect(403);
    await as(moderator.token)
      .put(flag(parking.id), { reason: 'spam' })
      .expect(400);
    await as(moderator.token)
      .put(flag(parking.id), { reason: 'other' })
      .expect(400);
    await as(moderator.token)
      .put(flag('unknown'), { reason: 'paying' })
      .expect(404);
    expect(await logActions()).toEqual([]);
  });
});
