import request from 'supertest';
import { createTestApp, TestApp } from '../support/http/create-test-app';

/** An origin allowed by default (app.config, without CORS_ORIGIN). */
const ORIGIN = 'http://localhost:5190';
const NEAR = '?lat=49.2583&lng=4.0317&radius=500';

describe('Transport on a slow network: preflight cache and compression (HTTP integration)', () => {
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

  it('lets the browser reuse the preflight of an authenticated call for 24 h', async () => {
    const response = await request(testApp.server)
      .options('/users/me')
      .set('Origin', ORIGIN)
      .set('Access-Control-Request-Method', 'GET')
      .set('Access-Control-Request-Headers', 'authorization')
      .expect(204);

    expect(response.headers['access-control-allow-origin']).toBe(ORIGIN);
    expect(response.headers['access-control-max-age']).toBe('86400');
  });

  it('compresses a large JSON answer when the client accepts gzip', async () => {
    const user = await testApp.factory.user().create();
    const token = await testApp.tokenFor(user.id);
    // Ten parkings make a list of a few KB, above the 1 KB threshold.
    for (let i = 0; i < 10; i += 1) {
      await testApp.factory
        .parking()
        .withCoordinates(49.2583 + i * 0.0002, 4.0317)
        .create();
    }

    const response = await request(testApp.server)
      .get(`/parkings${NEAR}`)
      .set('Authorization', `Bearer ${token}`)
      .set('Accept-Encoding', 'gzip')
      .expect(200);

    expect(response.headers['content-encoding']).toBe('gzip');
    // supertest decompresses: the body is still the usual JSON.
    expect((response.body as { parkings: unknown[] }).parkings).toHaveLength(
      10,
    );
  });

  it('leaves small answers as they are', async () => {
    const response = await request(testApp.server)
      .get('/health')
      .set('Accept-Encoding', 'gzip');

    expect(response.headers['content-encoding']).toBeUndefined();
  });
});
