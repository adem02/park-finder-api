import request from 'supertest';
import { eq } from 'drizzle-orm';
import { SYSTEM_USER } from '../../../src/domain/constants/user.constants';
import { users } from '../../../src/infrastructure/orm/drizzle/schema';
import { createTestApp, TestApp } from '../support/http/create-test-app';

describe('The PlaceGratos system account (HTTP integration)', () => {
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

  const register = (username: string) =>
    request(testApp.server)
      .post('/auth/register')
      .send({
        email: `${username}@example.com`,
        password: 'P@ssw0rd!',
        username,
      });

  describe('reserved usernames', () => {
    it.each([
      'PlaceGratos',
      'placegratos',
      'PIaceGratos',
      'compte-supprime-abc',
    ])(
      'refuses to register "%s", as a username not available, and creates nothing',
      async (username) => {
        const response = await register(username).expect(409);

        expect((response.body as { error: string }).error).toBe(
          'UsernameAlreadyTakenException',
        );
        expect(
          await testApp.drizzle.db
            .select()
            .from(users)
            .where(eq(users.email, `${username}@example.com`)),
        ).toEqual([]);
      },
    );

    it('still lets an ordinary username through', async () => {
      await register('gratos_fan').expect(201);
    });
  });

  it('cannot be deleted, even with a valid token in its name', async () => {
    await request(testApp.server)
      .delete('/users/me')
      .set('Authorization', `Bearer ${await testApp.tokenFor(SYSTEM_USER.id)}`)
      .expect(403);

    const [system] = await testApp.drizzle.db
      .select()
      .from(users)
      .where(eq(users.id, SYSTEM_USER.id));
    expect(system?.username).toBe('PlaceGratos');
  });

  it('lets anyone report one of its parkings (imported data can be wrong)', async () => {
    const parking = await testApp.factory
      .parking()
      .addedBy(SYSTEM_USER.id)
      .create();
    const reporter = await testApp.factory.user().create();

    await request(testApp.server)
      .post(`/parkings/${parking.id}/problem-reports`)
      .set('Authorization', `Bearer ${await testApp.tokenFor(reporter.id)}`)
      .send({ reason: 'paying' })
      .expect(204);
  });
});
