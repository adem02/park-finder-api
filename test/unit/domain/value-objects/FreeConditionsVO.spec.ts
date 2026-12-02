import { FreeConditionsVO } from '../../../../src/domain/value-objects/FreeConditions.vo';
import { InvalidFreeConditionsException } from '../../../../src/domain/exceptions/InvalidFreeConditions.exception';

describe('FreeConditionsVO', () => {
  it('is totally free by default, with no condition', () => {
    const conditions = FreeConditionsVO.create({});

    expect(conditions).toMatchObject({
      pricing: 'free',
      freeFirstMinutes: null,
      maxStayMinutes: null,
      discRequired: false,
      freeWindows: [],
    });
  });

  it.each([
    ['free first minutes', { freeFirstMinutes: 30 }],
    ['a maximum stay', { maxStayMinutes: 120 }],
    ['a disc', { discRequired: true }],
    [
      'a free window',
      { freeWindows: [{ days: ['su' as const], from: '00:00', to: '23:59' }] },
    ],
  ])('refuses %s on a totally free spot', (_label, params) => {
    expect(() =>
      FreeConditionsVO.create({ pricing: 'free', ...params }),
    ).toThrow(InvalidFreeConditionsException);
  });

  it('refuses a partially free spot without any condition', () => {
    expect(() => FreeConditionsVO.create({ pricing: 'partial' })).toThrow(
      'A partially free spot needs at least one condition.',
    );
  });

  it('combines the three conditions: windows, first minutes, maximum stay with a disc', () => {
    const conditions = FreeConditionsVO.create({
      pricing: 'partial',
      freeFirstMinutes: 30,
      maxStayMinutes: 120,
      discRequired: true,
      freeWindows: [
        { days: ['sa', 'mo', 'mo', 'tu'], from: '12:00', to: '14:00' },
        { days: ['su'], from: '19:00', to: '09:00' },
      ],
    });

    expect(conditions).toMatchObject({
      pricing: 'partial',
      freeFirstMinutes: 30,
      maxStayMinutes: 120,
      discRequired: true,
      // Days in week order, without repeats; past midnight kept as is.
      freeWindows: [
        { days: ['mo', 'tu', 'sa'], from: '12:00', to: '14:00' },
        { days: ['su'], from: '19:00', to: '09:00' },
      ],
    });
  });

  it.each([
    ['first minutes under 5', { freeFirstMinutes: 4 }],
    ['first minutes over 240', { freeFirstMinutes: 241 }],
    ['a fractional number of minutes', { freeFirstMinutes: 30.5 }],
    ['a stay under 15 minutes', { maxStayMinutes: 10 }],
    ['a stay over 24 hours', { maxStayMinutes: 1441 }],
    [
      'a disc without a maximum stay',
      { freeFirstMinutes: 30, discRequired: true },
    ],
  ])('refuses %s', (_label, params) => {
    expect(() =>
      FreeConditionsVO.create({ pricing: 'partial', ...params }),
    ).toThrow(InvalidFreeConditionsException);
  });

  it.each([
    ['no day', { days: [], from: '12:00', to: '14:00' }],
    ['an unknown day', { days: ['xx'], from: '12:00', to: '14:00' }],
    ['a time not in HH:MM', { days: ['mo'], from: '9:00', to: '14:00' }],
    ['24:00', { days: ['mo'], from: '12:00', to: '24:00' }],
    ['the same start and end', { days: ['mo'], from: '12:00', to: '12:00' }],
  ])('refuses a window with %s', (_label, window) => {
    expect(() =>
      FreeConditionsVO.create({
        pricing: 'partial',
        freeWindows: [window as never],
      }),
    ).toThrow('A free window needs days and two different times (HH:MM).');
  });

  it('refuses more than 3 windows', () => {
    const window = { days: ['mo' as const], from: '12:00', to: '14:00' };

    expect(() =>
      FreeConditionsVO.create({
        pricing: 'partial',
        freeWindows: [window, window, window, window],
      }),
    ).toThrow('At most 3 free windows.');
  });

  it('reads stored conditions back without checking them again', () => {
    expect(
      FreeConditionsVO.reconstitute({ pricing: 'partial', maxStayMinutes: 90 }),
    ).toMatchObject({
      pricing: 'partial',
      maxStayMinutes: 90,
    });
    expect(FreeConditionsVO.reconstitute({}).pricing).toBe('free');
  });
});
