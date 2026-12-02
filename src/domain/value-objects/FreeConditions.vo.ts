import {
  FREE_FIRST_MINUTES,
  FREE_WINDOWS_MAX,
  MAX_STAY_MINUTES,
  TIME_OF_DAY_PATTERN,
  WEEK_DAYS,
} from '../constants/parking.constants';
import { InvalidFreeConditionsException } from '../exceptions/InvalidFreeConditions.exception';
import type {
  FreeWindow,
  ParkingPricing,
  WeekDay,
} from '../types/parking.types';

export interface FreeConditionsParams {
  pricing?: ParkingPricing;
  /** "The first 30 minutes are free", then paying (OSM `fee:conditional=no @ (stay < 30 minutes)`). */
  freeFirstMinutes?: number | null;
  /** Free but limited to this stay (OSM `maxstay`). */
  maxStayMinutes?: number | null;
  /** A parking disc is required (zone bleue); only with a maximum stay. */
  discRequired?: boolean;
  /** Free time windows (OSM `fee:conditional=no @ (...)`). */
  freeWindows?: FreeWindow[] | null;
}

const inRange = (value: number, { min, max }: { min: number; max: number }) =>
  Number.isInteger(value) && value >= min && value <= max;

/**
 * How free a spot is (decisions.md, 2026-12-02): totally free, or partially free under structured
 * conditions that combine (free windows, free first minutes, maximum stay with a disc). Public
 * places only, so no "customers only".
 */
export class FreeConditionsVO {
  private constructor(
    readonly pricing: ParkingPricing,
    readonly freeFirstMinutes: number | null,
    readonly maxStayMinutes: number | null,
    readonly discRequired: boolean,
    readonly freeWindows: ReadonlyArray<FreeWindow>,
  ) {}

  /** Totally free: no condition. */
  static free(): FreeConditionsVO {
    return new FreeConditionsVO('free', null, null, false, []);
  }

  static create(params: FreeConditionsParams): FreeConditionsVO {
    const pricing = params.pricing ?? 'free';
    const freeFirstMinutes = params.freeFirstMinutes ?? null;
    const maxStayMinutes = params.maxStayMinutes ?? null;
    const discRequired = params.discRequired ?? false;
    const freeWindows = params.freeWindows ?? [];
    const hasCondition =
      freeFirstMinutes !== null ||
      maxStayMinutes !== null ||
      freeWindows.length > 0;

    if (pricing === 'free') {
      if (hasCondition || discRequired) {
        throw new InvalidFreeConditionsException(
          'A totally free spot has no condition.',
        );
      }
      return FreeConditionsVO.free();
    }
    if (!hasCondition) {
      throw new InvalidFreeConditionsException(
        'A partially free spot needs at least one condition.',
      );
    }
    if (
      freeFirstMinutes !== null &&
      !inRange(freeFirstMinutes, FREE_FIRST_MINUTES)
    ) {
      throw new InvalidFreeConditionsException(
        `Free first minutes must be between ${FREE_FIRST_MINUTES.min} and ${FREE_FIRST_MINUTES.max}.`,
      );
    }
    if (maxStayMinutes !== null && !inRange(maxStayMinutes, MAX_STAY_MINUTES)) {
      throw new InvalidFreeConditionsException(
        `Maximum stay must be between ${MAX_STAY_MINUTES.min} and ${MAX_STAY_MINUTES.max} minutes.`,
      );
    }
    if (discRequired && maxStayMinutes === null) {
      throw new InvalidFreeConditionsException(
        'A parking disc goes with a maximum stay.',
      );
    }
    if (freeWindows.length > FREE_WINDOWS_MAX) {
      throw new InvalidFreeConditionsException(
        `At most ${FREE_WINDOWS_MAX} free windows.`,
      );
    }
    freeWindows.forEach((window) => FreeConditionsVO.assertWindow(window));

    return new FreeConditionsVO(
      'partial',
      freeFirstMinutes,
      maxStayMinutes,
      discRequired,
      freeWindows.map((window) => ({
        // Days kept in week order, without repeats.
        days: WEEK_DAYS.filter((day) => window.days.includes(day)),
        from: window.from,
        to: window.to,
      })),
    );
  }

  /** Read back from the database: trusted, not checked again. */
  static reconstitute(params: FreeConditionsParams): FreeConditionsVO {
    return params.pricing === 'partial'
      ? new FreeConditionsVO(
          'partial',
          params.freeFirstMinutes ?? null,
          params.maxStayMinutes ?? null,
          params.discRequired ?? false,
          params.freeWindows ?? [],
        )
      : FreeConditionsVO.free();
  }

  private static assertWindow(window: FreeWindow): void {
    const validDays =
      Array.isArray(window.days) &&
      window.days.length > 0 &&
      window.days.every((day: WeekDay) => WEEK_DAYS.includes(day));
    if (
      !validDays ||
      !TIME_OF_DAY_PATTERN.test(window.from) ||
      !TIME_OF_DAY_PATTERN.test(window.to) ||
      window.from === window.to
    ) {
      throw new InvalidFreeConditionsException(
        'A free window needs days and two different times (HH:MM).',
      );
    }
  }
}
