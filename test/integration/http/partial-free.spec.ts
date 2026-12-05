import request from 'supertest';
import { createTestApp, TestApp } from '../support/http/create-test-app';

const CENTER = { latitude: 49.2583, longitude: 4.0317 };
const NEAR = `?lat=${CENTER.latitude}&lng=${CENTER.longitude}&radius=500`;

describe('Partially free spots: structured conditions (HTTP integration)', () => {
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

  /** POST /parkings/new is multipart: every field is a string, objects are JSON. */
  const add = (token: string, fields: Record<string, string>) => {
    let req = request(testApp.server)
      .post('/parkings/new')
      .set('Authorization', `Bearer ${token}`)
      .field('name', 'Rue de Vesle')
      .field('totalSpots', '12')
      .field('coordinates', JSON.stringify(CENTER));
    for (const [key, value] of Object.entries(fields))
      req = req.field(key, value);
    return req;
  };

  const get = (token: string, path: string) =>
    request(testApp.server).get(path).set('Authorization', `Bearer ${token}`);

  it('adds a partially free spot and shows its conditions on the details and in the search', async () => {
    const token = await signedIn();
    const windows = [
      {
        days: ['mo', 'tu', 'we', 'th', 'fr', 'sa'],
        from: '12:00',
        to: '14:00',
      },
      { days: ['su'], from: '00:00', to: '23:59' },
    ];

    const { id } = (
      await add(token, {
        pricing: 'partial',
        freeFirstMinutes: '30',
        maxStayMinutes: '120',
        discRequired: 'true',
        freeWindows: JSON.stringify(windows),
      }).expect(201)
    ).body as { id: string };

    const expected = {
      pricing: 'partial',
      freeConditions: {
        freeFirstMinutes: 30,
        maxStayMinutes: 120,
        discRequired: true,
        freeWindows: windows,
      },
    };
    expect(
      (await get(token, `/parkings/${id}`).expect(200)).body,
    ).toMatchObject(expected);
    const { parkings } = (await get(token, `/parkings${NEAR}`).expect(200))
      .body as {
      parkings: unknown[];
    };
    expect(parkings).toEqual([expect.objectContaining({ id, ...expected })]);
  });

  it('adds a totally free spot by default, with empty conditions', async () => {
    const token = await signedIn();

    const { id } = (await add(token, {}).expect(201)).body as { id: string };

    expect(
      (await get(token, `/parkings/${id}`).expect(200)).body,
    ).toMatchObject({
      pricing: 'free',
      freeConditions: {
        freeFirstMinutes: null,
        maxStayMinutes: null,
        discRequired: false,
        freeWindows: [],
      },
    });
  });

  it.each([
    ['partially free without any condition', { pricing: 'partial' }],
    [
      'totally free with a condition',
      { pricing: 'free', maxStayMinutes: '60' },
    ],
    [
      'a disc without a maximum stay',
      { pricing: 'partial', freeFirstMinutes: '30', discRequired: 'true' },
    ],
    [
      'first minutes out of range',
      { pricing: 'partial', freeFirstMinutes: '600' },
    ],
    ['windows that are not JSON', { pricing: 'partial', freeWindows: 'midi' }],
    [
      'a window with a bad time',
      {
        pricing: 'partial',
        freeWindows: JSON.stringify([
          { days: ['mo'], from: '25:00', to: '14:00' },
        ]),
      },
    ],
    [
      'a window with an unknown day',
      {
        pricing: 'partial',
        freeWindows: JSON.stringify([
          { days: ['lundi'], from: '12:00', to: '14:00' },
        ]),
      },
    ],
    ['an unknown pricing', { pricing: 'cheap' }],
  ])('refuses %s (400), and adds nothing', async (_label, fields) => {
    const token = await signedIn();

    await add(token, fields).expect(400);

    const { parkings } = (await get(token, `/parkings${NEAR}`).expect(200))
      .body as {
      parkings: unknown[];
    };
    expect(parkings).toEqual([]);
  });

  it('filters the search by pricing, and refuses an unknown value (400)', async () => {
    const token = await signedIn();
    const free = await testApp.factory.parking().create();
    const partial = await testApp.factory.parking().partiallyFree().create();
    const idsFor = async (pricing: string) =>
      (
        (await get(token, `/parkings${NEAR}&pricing=${pricing}`).expect(200))
          .body as { parkings: { id: string }[] }
      ).parkings.map((parking) => parking.id);

    expect(await idsFor('free')).toEqual([free.id]);
    expect(await idsFor('partial')).toEqual([partial.id]);
    await get(token, `/parkings${NEAR}&pricing=gratuit`).expect(400);
  });
});
