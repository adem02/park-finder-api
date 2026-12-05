import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { eq } from 'drizzle-orm';
import { openImportSource } from '../../seed/import/import-source';
import {
  ImportFile,
  ImportedParking,
  importParkings,
} from '../../seed/import/parkings-import';
import { SYSTEM_USER } from '../../src/domain/constants/user.constants';
import { parkings } from '../../src/infrastructure/orm/drizzle/schema';
import {
  createTestDatabase,
  TestDatabase,
} from './support/database/create-test-database';
import { resetDatabase } from './support/database/reset-database';
import { TestDataFactory } from './support/factories/test-data.factory';

const BASE = { latitude: 49.25, longitude: 4.03 };
/** About 33 m north of BASE: inside the parking radius (50 m), outside the street one (15 m). */
const NORTH_33M = { latitude: 49.2503, longitude: 4.03 };
/** About 33 m south of BASE, 66 m from NORTH_33M: no duplicate inside the file. */
const SOUTH_33M = { latitude: 49.2497, longitude: 4.03 };

const place = (overrides: Partial<ImportedParking>): ImportedParking => ({
  id: 'osm-way-1',
  name: 'Parking rue de Vesle',
  totalSpots: 20,
  ...BASE,
  ...overrides,
});

const file = (data: Partial<ImportFile>): ImportFile => ({
  city: 'Reims',
  licence: 'ODbL',
  ...data,
});

/** seed/import-parkings.ts on the test database. */
describe('Parkings import (integration)', () => {
  let testDb: TestDatabase;
  let factory: TestDataFactory;

  const rowOf = async (id: string) => {
    const [row] = await testDb.drizzleService.db
      .select()
      .from(parkings)
      .where(eq(parkings.id, id));
    return row;
  };

  beforeAll(async () => {
    testDb = await createTestDatabase();
    factory = new TestDataFactory(testDb.drizzleService);
  });

  afterEach(async () => {
    await resetDatabase(testDb.drizzleService);
  });

  afterAll(async () => {
    await testDb.stop();
  });

  it('inserts free and partially free places, authored by the system account, with a location', async () => {
    const report = await importParkings(
      testDb.drizzleService,
      file({
        parkings: [
          place({}),
          place({
            id: 'reims-ville-12',
            name: 'Places rue de Talleyrand',
            kind: 'street',
            latitude: 49.26,
            pricing: 'partial',
            freeFirstMinutes: 15,
            freeWindows: [{ days: ['su'], from: '00:00', to: '23:59' }],
          }),
        ],
      }),
      { apply: true },
    );

    expect(report.inserted).toHaveLength(2);
    const free = await rowOf('osm-way-1');
    expect(free.pricing).toBe('free');
    expect(free.addedById).toBe(SYSTEM_USER.id);
    expect(free.location).not.toBeNull();
    const partial = await rowOf('reims-ville-12');
    expect(partial.kind).toBe('street');
    expect(partial.pricing).toBe('partial');
    expect(partial.freeFirstMinutes).toBe(15);
    expect(partial.freeWindows).toEqual([
      { days: ['su'], from: '00:00', to: '23:59' },
    ]);
  });

  it('writes nothing in simulation, with the same report', async () => {
    const report = await importParkings(
      testDb.drizzleService,
      file({ parkings: [place({})] }),
      { apply: false },
    );

    expect(report.inserted).toEqual(['Parking rue de Vesle']);
    expect(await rowOf('osm-way-1')).toBeUndefined();
  });

  it('skips duplicates by id and by distance, with the radius of the new place kind', async () => {
    await factory
      .parking()
      .withId('existing')
      .withCoordinates(BASE.latitude, BASE.longitude)
      .create();

    const report = await importParkings(
      testDb.drizzleService,
      file({
        parkings: [
          place({ id: 'existing', latitude: 49.3 }),
          place({ id: 'parking-near', ...NORTH_33M }),
          place({
            id: 'street-near',
            name: 'Places rue Chanzy',
            kind: 'street',
            ...SOUTH_33M,
          }),
        ],
      }),
      { apply: true },
    );

    expect(await rowOf('parking-near')).toBeUndefined();
    expect(await rowOf('street-near')).toBeDefined();
    expect(report.inserted).toEqual(['Places rue Chanzy']);
    expect(report.skipped).toHaveLength(2);
  });

  it('corrects the free conditions of a place still owned by the system account only', async () => {
    await factory
      .parking()
      .withId('osm-way-592748281')
      .addedBy(SYSTEM_USER.id)
      .create();
    const owner = await factory.user().create();
    await factory
      .parking()
      .withId('community')
      .withCoordinates(49.3, 4.1)
      .addedBy(owner.id)
      .create();
    const correction = {
      pricing: 'partial' as const,
      freeFirstMinutes: 120,
      freeWindows: [
        {
          days: ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'],
          from: '20:00',
          to: '08:00',
        },
      ] as ImportedParking['freeWindows'],
    };

    const report = await importParkings(
      testDb.drizzleService,
      file({
        corrections: [
          {
            id: 'osm-way-592748281',
            name: 'Parking Kochman (visiteurs CHU)',
            ...correction,
          },
          { id: 'community', ...correction },
        ],
      }),
      { apply: true },
    );

    expect(report.corrected).toEqual(['osm-way-592748281']);
    expect(report.notCorrected).toEqual(['community']);
    const corrected = await rowOf('osm-way-592748281');
    expect(corrected.pricing).toBe('partial');
    expect(corrected.freeFirstMinutes).toBe(120);
    expect(corrected.name).toBe('Parking Kochman (visiteurs CHU)');
    expect((await rowOf('community')).pricing).toBe('free');
  });

  it('refuses the whole file when one place is invalid, before writing anything', async () => {
    await expect(
      importParkings(
        testDb.drizzleService,
        file({
          parkings: [
            place({}),
            place({ id: 'bad', latitude: 49.4, pricing: 'partial' }),
          ],
        }),
        { apply: true },
      ),
    ).rejects.toThrow(/bad: free conditions/);
    expect(await rowOf('osm-way-1')).toBeUndefined();
  });

  it('imports a compressed NDJSON file read as a stream', async () => {
    const path = join(
      mkdtempSync(join(tmpdir(), 'import-')),
      'nantes.ndjson.gz',
    );
    const lines = [
      { type: 'meta', city: 'Nantes', licence: 'Licence Ouverte' },
      { type: 'parking', ...place({ id: 'nantes-1' }) },
      {
        type: 'parking',
        ...place({
          id: 'nantes-2',
          name: 'Places rue Crébillon',
          kind: 'street',
          ...SOUTH_33M,
        }),
      },
    ];
    writeFileSync(
      path,
      gzipSync(lines.map((line) => JSON.stringify(line)).join('\n')),
    );

    const report = await importParkings(
      testDb.drizzleService,
      await openImportSource(path),
      { apply: true },
    );

    expect(report.inserted).toHaveLength(2);
    expect((await rowOf('nantes-2')).kind).toBe('street');
  });
});
