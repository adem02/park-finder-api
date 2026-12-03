import request from 'supertest';
import { eq } from 'drizzle-orm';
import { users } from '../../../src/infrastructure/orm/drizzle/schema';
import { createTestApp, TestApp } from '../support/http/create-test-app';

describe('PATCH /users/me: edit one’s profile (HTTP integration)', () => {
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

  const signedIn = async (username = 'jeandupont', photoUrl?: string) => {
    const builder = testApp.factory.user().withUsername(username);
    const user = await (
      photoUrl ? builder.withPhoto(photoUrl) : builder
    ).create();
    return { id: user.id, token: await testApp.tokenFor(user.id) };
  };

  const patch = (token: string, body: object) =>
    request(testApp.server)
      .patch('/users/me')
      .set('Authorization', `Bearer ${token}`)
      .send(body);

  /** The profile as GET /users/me shows it: identity under `user`. */
  const me = async (token: string) =>
    (
      (
        await request(testApp.server)
          .get('/users/me')
          .set('Authorization', `Bearer ${token}`)
          .expect(200)
      ).body as { user: { username: string; photoUrl?: string | null } }
    ).user;

  it('renames: the new username shows on the profile at once (same token)', async () => {
    const { id, token } = await signedIn();

    const response = await patch(token, { username: '  camille_r ' }).expect(
      200,
    );

    expect(response.body).toEqual({
      id,
      username: 'camille_r',
      photoUrl: null,
    });
    expect((await me(token)).username).toBe('camille_r');
  });

  it('refuses a username taken by another account, whatever the case (409)', async () => {
    await testApp.factory.user().withUsername('karim').create();
    const { token } = await signedIn();

    const response = await patch(token, { username: 'KARIM' }).expect(409);

    expect((response.body as { error: string }).error).toBe(
      'UsernameAlreadyTakenException',
    );
    expect((await me(token)).username).toBe('jeandupont');
  });

  it('lets someone change only the case of their own username', async () => {
    const { token } = await signedIn();

    await patch(token, { username: 'JeanDupont' }).expect(200);

    expect((await me(token)).username).toBe('JeanDupont');
  });

  it('removes the Google photo, and Google does not bring it back on its own', async () => {
    const { id, token } = await signedIn(
      'jeandupont',
      'https://lh3.googleusercontent.com/a/photo',
    );

    const response = await patch(token, { removePhoto: true }).expect(200);

    expect((response.body as { photoUrl: string | null }).photoUrl).toBeNull();
    const [row] = await testApp.drizzle.db
      .select()
      .from(users)
      .where(eq(users.id, id));
    expect(row?.photoUrl).toBeNull();
  });

  it.each([
    ['a username too short once trimmed', { username: '  ab ' }],
    ['a field that cannot be edited', { email: 'other@example.com' }],
    ['removePhoto set to false', { removePhoto: false }],
  ])('refuses %s (400)', async (_label, body) => {
    const { token } = await signedIn();

    await patch(token, body).expect(400);

    expect((await me(token)).username).toBe('jeandupont');
  });

  it('refuses a reserved username like a taken one (409)', async () => {
    const { token } = await signedIn();

    await patch(token, { username: 'Place Gratos' }).expect(409);
  });

  it('refuses an anonymous request (401)', async () => {
    await request(testApp.server)
      .patch('/users/me')
      .send({ username: 'camille_r' })
      .expect(401);
  });

  it('makes sign-up case-insensitive too: « KARIM » is taken when « karim » exists', async () => {
    await testApp.factory.user().withUsername('karim').create();

    await request(testApp.server)
      .post('/auth/register')
      .send({
        email: 'karim2@example.com',
        password: 'P@ssw0rd!',
        username: 'KARIM',
      })
      .expect(409);
  });
});
