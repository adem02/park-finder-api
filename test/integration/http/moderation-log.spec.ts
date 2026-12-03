import { eq } from 'drizzle-orm';
import request from 'supertest';
import { userRoles } from '../../../src/infrastructure/orm/drizzle/schema';
import type { StoredRole } from '../../../src/domain/types/role.types';
import { createTestApp, TestApp } from '../support/http/create-test-app';

interface LogBody {
  items: {
    id: string;
    action: string;
    actor: { id: string; username: string | null; role: string };
    target: {
      type: string;
      username: string | null;
      parkingName: string | null;
    };
    reason: string | null;
    metadata: Record<string, string> | null;
  }[];
  nextCursor: string | null;
}

describe('Moderation log (HTTP integration)', () => {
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

  const logOf = (token: string, query: Record<string, string> = {}) =>
    request(testApp.server)
      .get('/moderation/log')
      .query(query)
      .set('Authorization', `Bearer ${token}`);

  const bodyOf = async (token: string, query: Record<string, string> = {}) =>
    (await logOf(token, query).expect(200)).body as LogBody;

  /** Through the real routes: a moderator hides a comment, then an admin mutes its author. */
  const scene = async () => {
    const author = await member(null, 'troll');
    const moderator = await member('moderator', 'modo');
    const admin = await member('admin', 'chef');
    const parking = await testApp.factory
      .parking()
      .withName('Parking Erlon')
      .addedBy(author.id)
      .create();
    const comment = await testApp.factory
      .comment()
      .forParking(parking.id)
      .writtenBy(author.id)
      .withContent('Texte injurieux')
      .create();
    await request(testApp.server)
      .put(`/moderation/comments/${comment.id}/hidden`)
      .set('Authorization', `Bearer ${moderator.token}`)
      .send({ reason: 'spam', note: 'Lien publicitaire' })
      .expect(204);
    await request(testApp.server)
      .post(`/moderation/users/${author.id}/mutes`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ reason: 'Publicités répétées', duration: '24h' })
      .expect(201);
    return { author, moderator, admin };
  };

  it('shows an admin every entry, newest first, with names and the parking, never the content', async () => {
    const { moderator, admin } = await scene();

    const body = await bodyOf(admin.token);

    expect(body.items.map((item) => item.action)).toEqual([
      'user.muted',
      'comment.hidden',
    ]);
    expect(body.items[0]).toMatchObject({
      actor: { id: admin.id, username: 'chef', role: 'admin' },
      target: { type: 'user', username: 'troll' },
      reason: 'Publicités répétées',
    });
    expect(body.items[1]).toMatchObject({
      actor: { id: moderator.id, username: 'modo', role: 'moderator' },
      target: { type: 'comment', parkingName: 'Parking Erlon' },
      reason: 'Lien publicitaire',
      metadata: { reasonCode: 'spam' },
    });
    expect(JSON.stringify(body)).not.toContain('Texte injurieux');
    expect(body.nextCursor).toBeNull();
  });

  it('shows a moderator only his own entries', async () => {
    const { moderator } = await scene();

    const body = await bodyOf(moderator.token);

    expect(body.items.map((item) => item.action)).toEqual(['comment.hidden']);
  });

  it('filters by person and by action', async () => {
    const { author, moderator, admin } = await scene();

    const aboutAuthor = await bodyOf(admin.token, { person: author.id });
    const byModerator = await bodyOf(admin.token, { person: moderator.id });
    const mutes = await bodyOf(admin.token, { action: 'user.muted' });

    // The hidden comment is about its content, not the person: only the mute names the author.
    expect(aboutAuthor.items.map((item) => item.action)).toEqual([
      'user.muted',
    ]);
    expect(byModerator.items.map((item) => item.action)).toEqual([
      'comment.hidden',
    ]);
    expect(mutes.items).toHaveLength(1);
  });

  it('pages with an opaque cursor', async () => {
    const { admin } = await scene();

    const first = await bodyOf(admin.token, { limit: '1' });
    const second = await bodyOf(admin.token, {
      limit: '1',
      cursor: first.nextCursor ?? '',
    });

    expect(first.items.map((item) => item.action)).toEqual(['user.muted']);
    expect(second.items.map((item) => item.action)).toEqual(['comment.hidden']);
    expect(second.nextCursor).toBeNull();
  });

  it('refuses a bad cursor or an unknown action (400)', async () => {
    const { admin } = await scene();

    await logOf(admin.token, { cursor: 'not-a-cursor' }).expect(400);
    await logOf(admin.token, { action: 'user.deleted' }).expect(400);
  });

  it('refuses a plain user, and a role removed during the session at the next request', async () => {
    const { author, moderator } = await scene();
    await logOf(author.token).expect(403);
    await logOf(moderator.token).expect(200);

    await testApp.drizzle.db
      .delete(userRoles)
      .where(eq(userRoles.userId, moderator.id));

    await logOf(moderator.token).expect(403);
  });
});
