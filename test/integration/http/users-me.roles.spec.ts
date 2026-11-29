import request from 'supertest';
import { eq } from 'drizzle-orm';
import { userRoles } from '../../../src/infrastructure/orm/drizzle/schema';
import { UserRoleBuilder } from '../support/builders/user-role.builder';
import { createTestApp, TestApp } from '../support/http/create-test-app';

interface MeBody {
  role: string;
  permissions: string[];
}

describe('Roles seen through GET /users/me (HTTP integration)', () => {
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

  const me = async (token: string) => {
    const response = await request(testApp.server)
      .get('/users/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    return response.body as MeBody;
  };

  it('shows a plain user with no team permission', async () => {
    const user = await testApp.factory.user().create();

    const body = await me(await testApp.tokenFor(user.id));

    expect(body.role).toBe('user');
    expect(body.permissions).toEqual([]);
  });

  it('shows a moderator with their permissions', async () => {
    const { userId } = await testApp.factory
      .userRole()
      .withRole('moderator')
      .create();

    const body = await me(await testApp.tokenFor(userId));

    expect(body.role).toBe('moderator');
    expect(body.permissions).toContain('comment.hide');
    expect(body.permissions).not.toContain('moderators.manage');
  });

  it('shows a super-admin with every permission, moderators.manage included', async () => {
    const { userId } = await testApp.factory
      .userRole()
      .withRole('super_admin')
      .create();

    const body = await me(await testApp.tokenFor(userId));

    expect(body.role).toBe('super_admin');
    expect(body.permissions).toContain('moderators.manage');
  });

  it('applies a role removed during the session at the next request, with the same token', async () => {
    const { userId } = await testApp.factory
      .userRole()
      .withRole('moderator')
      .create();
    const token = await testApp.tokenFor(userId);
    expect((await me(token)).role).toBe('moderator');

    await UserRoleBuilder.remove(testApp.drizzle, userId);

    const body = await me(token);
    expect(body.role).toBe('user');
    expect(body.permissions).toEqual([]);
  });

  it('refuses an anonymous request', async () => {
    await request(testApp.server).get('/users/me').expect(401);
  });

  it('refuses a role smuggled into the sign-up body, and grants none', async () => {
    const response = await request(testApp.server)
      .post('/auth/register')
      .send({
        email: 'mallory@test.local',
        password: 'P@ssw0rd!',
        username: 'mallory',
        role: 'super_admin',
      })
      .expect(400);

    expect(JSON.stringify(response.body)).toContain('role');
    expect(await testApp.drizzle.db.select().from(userRoles)).toEqual([]);
  });

  it('removes the role of a moderator who deletes their account', async () => {
    const { userId } = await testApp.factory
      .userRole()
      .withRole('moderator')
      .create();
    const token = await testApp.tokenFor(userId);

    await request(testApp.server)
      .delete('/users/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(204);

    expect(
      await testApp.drizzle.db
        .select()
        .from(userRoles)
        .where(eq(userRoles.userId, userId)),
    ).toEqual([]);
    // Their access token is still valid for a few minutes: it no longer carries any team power.
    expect((await me(token)).role).toBe('user');
  });
});
