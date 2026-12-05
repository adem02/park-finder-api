import {
  ImportedParking,
  validateImportFile,
} from '../../../seed/import/parkings-import';

const parking = (
  overrides: Partial<ImportedParking> = {},
): ImportedParking => ({
  id: 'osm-way-1',
  name: 'Parking rue de Vesle',
  totalSpots: 20,
  latitude: 49.25,
  longitude: 4.03,
  ...overrides,
});

const file = (parkings: ImportedParking[], corrections = []) => ({
  city: 'Reims',
  licence: 'ODbL',
  parkings,
  corrections,
});

const EVENINGS = [
  {
    days: ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'],
    from: '19:00',
    to: '09:00',
  },
] as ImportedParking['freeWindows'];

describe('validateImportFile', () => {
  it('should accept a totally free parking and a partially free street place', () => {
    expect(() =>
      validateImportFile(
        file([
          parking(),
          parking({
            id: 'reims-ville-12',
            kind: 'street',
            latitude: 49.26,
            pricing: 'partial',
            freeFirstMinutes: 15,
            freeWindows: EVENINGS,
          }),
        ]),
      ),
    ).not.toThrow();
  });

  it('should refuse free conditions the app would refuse', () => {
    expect(() =>
      validateImportFile(file([parking({ pricing: 'partial' })])),
    ).toThrow(/free conditions/);
    expect(() =>
      validateImportFile(
        file([
          parking({
            pricing: 'partial',
            discRequired: true,
            freeFirstMinutes: 30,
          }),
        ]),
      ),
    ).toThrow(/free conditions/);
    expect(() =>
      validateImportFile(file([parking({ freeFirstMinutes: 30 })])),
    ).toThrow(/free conditions/);
  });

  it('should refuse an invalid name, capacity, kind or id', () => {
    expect(() => validateImportFile(file([parking({ name: 'P' })]))).toThrow(
      /name/,
    );
    expect(() =>
      validateImportFile(file([parking({ totalSpots: 1001 })])),
    ).toThrow(/totalSpots/);
    expect(() =>
      validateImportFile(file([parking({ kind: 'garage' as never })])),
    ).toThrow(/kind/);
    expect(() =>
      validateImportFile(file([parking({ id: 'osm/way/1' })])),
    ).toThrow(/id/);
  });

  it('should refuse two parkings of the file closer than the duplicate radius', () => {
    // About 33 m apart: a duplicate for two parkings (50 m), not for two street places (15 m).
    const north = { latitude: 49.2503 };
    expect(() =>
      validateImportFile(
        file([parking(), parking({ id: 'osm-way-2', ...north })]),
      ),
    ).toThrow(/à moins de 50 m/);
    expect(() =>
      validateImportFile(
        file([
          parking({ kind: 'street' }),
          parking({ id: 'osm-way-2', kind: 'street', ...north }),
        ]),
      ),
    ).not.toThrow();
  });

  it('should refuse the same id twice and an invalid correction', () => {
    expect(() =>
      validateImportFile(file([parking(), parking({ latitude: 49.3 })])),
    ).toThrow(/id en double/);
    expect(() =>
      validateImportFile({
        ...file([]),
        corrections: [{ id: 'osm-way-9', pricing: 'partial' }],
      }),
    ).toThrow(/osm-way-9: free conditions/);
  });
});
