import request from 'supertest';
import { createTestApp, TestApp } from '../support/http/create-test-app';

describe('POST /auth/refresh: resume a session in one round trip (HTTP integration)', () => {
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

  /** Signs up and returns the refresh cookie the server set (sent back by hand). */
  const signUp = async () => {
    const response = await request(testApp.server)
      .post('/auth/register')
      .send({
        email: 'camille@example.com',
        password: 'P@ssw0rd!',
        username: 'camille_r',
      })
      .expect(201);
    const cookies = response.headers['set-cookie'] as unknown as string[];
    return cookies.map((cookie) => cookie.split(';')[0]).join('; ');
  };

  it('returns the new access token and who the session belongs to (no /users/me needed)', async () => {
    const cookie = await signUp();

    const response = await request(testApp.server)
      .post('/auth/refresh')
      .set('Cookie', cookie)
      .expect(200);

    const body = response.body as {
      accessToken: string;
      user: { id: string; username: string; email: string };
    };
    expect(body.accessToken).toEqual(expect.any(String));
    expect(body.user).toMatchObject({
      username: 'camille_r',
      email: 'camille@example.com',
    });
  });

  it('still refuses a session without a cookie (401)', async () => {
    await request(testApp.server).post('/auth/refresh').expect(401);
  });
});
