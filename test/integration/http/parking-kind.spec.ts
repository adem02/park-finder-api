import request from 'supertest';
import { createTestApp, TestApp } from '../support/http/create-test-app';

// Reims city center; ~0.00009° of latitude ≈ 10 m, 0.00018° ≈ 20 m.
const CENTER = { latitude: 49.2583, longitude: 4.0317 };
const NEAR = `?lat=${CENTER.latitude}&lng=${CENTER.longitude}&radius=500`;
const metersNorth = (meters: number) => ({
  latitude: CENTER.latitude + meters * 0.000009,
  longitude: CENTER.longitude,
});

interface NearbyBody {
  parkings: { id: string; name: string; kind: string }[];
}

describe('Parking kind: car park or street spaces (HTTP integration)', () => {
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

  const signedIn = async () => {
    const user = await testApp.factory.user().create();
    return testApp.tokenFor(user.id);
  };

  /** POST /parkings/new is multipart (photos): fields are strings, coordinates a JSON string. */
  const add = (
    token: string,
    fields: { name: string; kind?: string; coordinates?: object },
  ) => {
    const req = request(testApp.server)
      .post('/parkings/new')
      .set('Authorization', `Bearer ${token}`)
      .field('name', fields.name)
      .field('totalSpots', '6')
      .field('coordinates', JSON.stringify(fields.coordinates ?? CENTER));
    return fields.kind === undefined ? req : req.field('kind', fields.kind);
  };

  it('adds street spaces, then shows the kind on the details and in the nearby search', async () => {
    const token = await signedIn();

    const { id } = (
      await add(token, { name: 'Rue de Vesle', kind: 'street' }).expect(201)
    ).body as { id: string };

    const details = await request(testApp.server)
      .get(`/parkings/${id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(details.body).toMatchObject({ id, kind: 'street' });

    const nearby = (
      await request(testApp.server)
        .get(`/parkings${NEAR}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200)
    ).body as NearbyBody;
    expect(nearby.parkings).toEqual([
      expect.objectContaining({ id, kind: 'street' }),
    ]);
  });

  it('adds a car park when no kind is sent (older clients)', async () => {
    const token = await signedIn();

    const { id } = (await add(token, { name: 'Parking Erlon' }).expect(201))
      .body as { id: string };

    const details = await request(testApp.server)
      .get(`/parkings/${id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(details.body).toMatchObject({ kind: 'parking' });
  });

  it('refuses an unknown kind (400)', async () => {
    const token = await signedIn();

    await add(token, { name: 'Parking Erlon', kind: 'garage' }).expect(400);
  });

  it('accepts street spaces 20 m from other spaces, but not a car park 20 m from a car park', async () => {
    const token = await signedIn();
    await testApp.factory
      .parking()
      .withKind('street')
      .withCoordinates(CENTER.latitude, CENTER.longitude)
      .create();

    await add(token, {
      name: 'Rue de Vesle (suite)',
      kind: 'street',
      coordinates: metersNorth(20),
    }).expect(201);
    await add(token, {
      name: 'Rue de Vesle (trop près)',
      kind: 'street',
      coordinates: metersNorth(5),
    }).expect(409);

    const other = await testApp.factory
      .parking()
      .withCoordinates(CENTER.latitude + 0.01, CENTER.longitude)
      .create();
    await add(token, {
      name: 'Parking voisin',
      coordinates: {
        latitude: other.latitude + 20 * 0.000009,
        longitude: other.longitude,
      },
    }).expect(409);
  });
});
