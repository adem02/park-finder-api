import { sql, TransactionRollbackError } from 'drizzle-orm';
import { DrizzleService } from '../../src/infrastructure/orm/drizzle/Drizzle.service';
import {
  DUPLICATE_RADIUS_BY_KIND,
  PARKING_KINDS,
  PARKING_NAME_MAX_LENGTH,
  PARKING_NAME_MIN_LENGTH,
  PARKING_TOTAL_SPOTS_MAX,
  PARKING_TOTAL_SPOTS_MIN,
} from '../../src/domain/constants/parking.constants';
import { SYSTEM_USER } from '../../src/domain/constants/user.constants';
import type {
  FreeWindow,
  ParkingKind,
  ParkingPricing,
} from '../../src/domain/types/parking.types';
import { FreeConditionsVO } from '../../src/domain/value-objects/FreeConditions.vo';
import { ImportSource, sourceFromImportFile } from './import-source';

/**
 * Import of real parkings, production included (files prepared by
 * parkings-data/scripts/build_import.py in the workspace repo). No fictitious data, unlike `yarn seed`.
 *
 * - Free conditions go through `FreeConditionsVO.create`: the same rules as a parking added in the app.
 * - Duplicates follow the app's rule, by kind of the new place (50 m for a parking, 15 m for a street
 *   place), against the database and inside the file.
 * - Corrections change the free conditions of an existing parking, only while the system account still
 *   owns it (a parking given to the community is not rewritten by an import).
 */

/** Free conditions as written in an import file (absent fields: totally free). */
export interface ImportedFreeConditions {
  pricing?: ParkingPricing;
  freeFirstMinutes?: number;
  maxStayMinutes?: number;
  discRequired?: boolean;
  freeWindows?: FreeWindow[];
}

export interface ImportedParking extends ImportedFreeConditions {
  id: string;
  name: string;
  totalSpots: number;
  /** Absent: parking (the column default). */
  kind?: ParkingKind;
  latitude: number;
  longitude: number;
}

export interface ParkingCorrection extends ImportedFreeConditions {
  id: string;
  /** New name, when the source gave a misleading one. Absent: unchanged. */
  name?: string;
  reason?: string;
  source?: string;
}

export interface ImportFile {
  city: string;
  licence: string;
  parkings?: ImportedParking[];
  corrections?: ParkingCorrection[];
}

export interface ImportReport {
  applied: boolean;
  inserted: string[];
  skipped: string[];
  corrected: string[];
  notCorrected: string[];
}

const ID_PATTERN = /^[\w-]+$/;
const INSERT_BATCH = 500;

const freeConditionsOf = (item: ImportedFreeConditions): FreeConditionsVO =>
  FreeConditionsVO.create({
    pricing: item.pricing ?? 'free',
    freeFirstMinutes: item.freeFirstMinutes ?? null,
    maxStayMinutes: item.maxStayMinutes ?? null,
    discRequired: item.discRequired ?? false,
    freeWindows: item.freeWindows ?? null,
  });

function distanceMeters(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
): number {
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const h =
    Math.sin(rad(b.latitude - a.latitude) / 2) ** 2 +
    Math.cos(rad(a.latitude)) *
      Math.cos(rad(b.latitude)) *
      Math.sin(rad(b.longitude - a.longitude) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

function problemsOf(parking: ImportedParking): string[] {
  const problems: string[] = [];
  if (!ID_PATTERN.test(parking.id)) problems.push('id');
  if (
    typeof parking.name !== 'string' ||
    parking.name.length < PARKING_NAME_MIN_LENGTH ||
    parking.name.length > PARKING_NAME_MAX_LENGTH
  ) {
    problems.push('name');
  }
  if (
    !Number.isInteger(parking.totalSpots) ||
    parking.totalSpots < PARKING_TOTAL_SPOTS_MIN ||
    parking.totalSpots > PARKING_TOTAL_SPOTS_MAX
  ) {
    problems.push('totalSpots');
  }
  if (!(Math.abs(parking.latitude) <= 90)) problems.push('latitude');
  if (!(Math.abs(parking.longitude) <= 180)) problems.push('longitude');
  if (
    parking.kind !== undefined &&
    !(PARKING_KINDS as readonly string[]).includes(parking.kind)
  ) {
    problems.push('kind');
  }
  try {
    freeConditionsOf(parking);
  } catch (error) {
    problems.push(`free conditions (${(error as Error).message})`);
  }
  return problems;
}

/**
 * Validation of an import file, place by place (a file read as a stream is never held whole):
 * every parking valid for the domain, ids unique, no two parkings of the file closer than the duplicate
 * radius (the smaller of the two kinds), every correction valid. Duplicates are found with a grid of
 * cells of about 55 m, larger than the largest radius (50 m): only the 9 neighbouring cells are compared.
 */
export class ImportValidator {
  private readonly problems: string[] = [];
  private readonly ids = new Set<string>();
  private readonly cells = new Map<string, ImportedParking[]>();
  private parkingCount = 0;
  private correctionCount = 0;

  private static readonly CELL_LAT = 0.0005;
  private static readonly CELL_LNG = 0.0008;

  addParking(parking: ImportedParking): void {
    this.parkingCount += 1;
    const own = problemsOf(parking);
    if (own.length > 0) this.problems.push(`${parking.id}: ${own.join(', ')}`);
    if (this.ids.has(parking.id))
      this.problems.push(`${parking.id}: id en double`);
    this.ids.add(parking.id);
    if (
      own.some((problem) => problem === 'latitude' || problem === 'longitude')
    )
      return;

    const row = Math.floor(parking.latitude / ImportValidator.CELL_LAT);
    const column = Math.floor(parking.longitude / ImportValidator.CELL_LNG);
    for (let r = row - 1; r <= row + 1; r++) {
      for (let c = column - 1; c <= column + 1; c++) {
        for (const other of this.cells.get(`${r}:${c}`) ?? []) {
          const radius = Math.min(
            DUPLICATE_RADIUS_BY_KIND[other.kind ?? 'parking'],
            DUPLICATE_RADIUS_BY_KIND[parking.kind ?? 'parking'],
          );
          if (distanceMeters(other, parking) < radius) {
            this.problems.push(
              `${other.id} et ${parking.id} : à moins de ${radius} m`,
            );
          }
        }
      }
    }
    const key = `${row}:${column}`;
    const cell = this.cells.get(key) ?? [];
    cell.push(parking);
    this.cells.set(key, cell);
  }

  addCorrection(correction: ParkingCorrection): void {
    this.correctionCount += 1;
    if (!ID_PATTERN.test(correction.id))
      this.problems.push(`${correction.id}: id`);
    if (
      correction.name !== undefined &&
      (correction.name.length < PARKING_NAME_MIN_LENGTH ||
        correction.name.length > PARKING_NAME_MAX_LENGTH)
    ) {
      this.problems.push(`${correction.id}: name`);
    }
    try {
      freeConditionsOf(correction);
    } catch (error) {
      this.problems.push(
        `${correction.id}: free conditions (${(error as Error).message})`,
      );
    }
  }

  /** Throws with the first 50 problems if there is any; otherwise returns the counts. */
  finish(): { parkings: number; corrections: number } {
    if (this.problems.length > 0) {
      throw new Error(
        `Fichier invalide (${this.problems.length} problèmes) :\n- ${this.problems.slice(0, 50).join('\n- ')}`,
      );
    }
    return { parkings: this.parkingCount, corrections: this.correctionCount };
  }
}

/** Checks a whole source before anything is written (first pass over the file). */
export async function validateImportSource(
  source: ImportSource,
): Promise<{ parkings: number; corrections: number }> {
  await source.meta();
  const validator = new ImportValidator();
  for await (const record of source.records()) {
    if (record.type === 'parking') validator.addParking(record.parking);
    else validator.addCorrection(record.correction);
  }
  return validator.finish();
}

/** Same checks on an in-memory file. */
export function validateImportFile(data: ImportFile): void {
  const validator = new ImportValidator();
  for (const parking of data.parkings ?? []) validator.addParking(parking);
  for (const correction of data.corrections ?? [])
    validator.addCorrection(correction);
  validator.finish();
}

const isSource = (input: ImportFile | ImportSource): input is ImportSource =>
  typeof (input as ImportSource).records === 'function';

/**
 * Inserts the parkings that are not duplicates and applies the corrections, in one transaction, reading
 * the source as a stream (batches of 500). The source is validated first (a first pass over the file).
 * Without `apply`, everything runs then is rolled back: the report is exact and nothing is written.
 */
export async function importParkings(
  drizzleService: DrizzleService,
  input: ImportFile | ImportSource,
  options: { apply: boolean },
): Promise<ImportReport> {
  const source = isSource(input) ? input : sourceFromImportFile(input);
  await validateImportSource(source);
  const report: ImportReport = {
    applied: options.apply,
    inserted: [],
    skipped: [],
    corrected: [],
    notCorrected: [],
  };

  try {
    await drizzleService.db.transaction(async (tx) => {
      const insertBatch = async (batch: ImportedParking[]) => {
        if (batch.length === 0) return;
        const rows = sql.join(
          batch.map((parking) => {
            const conditions = freeConditionsOf(parking);
            const kind = parking.kind ?? 'parking';
            const windows =
              conditions.freeWindows.length > 0
                ? JSON.stringify(conditions.freeWindows)
                : null;
            return sql`(${parking.id}, ${parking.name}, ${parking.totalSpots}::int,
              ${kind}::"ParkingKind", ${conditions.pricing}::"ParkingPricing",
              ${conditions.freeFirstMinutes}::int, ${conditions.maxStayMinutes}::int,
              ${conditions.discRequired}::boolean, ${windows}::jsonb,
              ${parking.latitude}::float8, ${parking.longitude}::float8,
              ${DUPLICATE_RADIUS_BY_KIND[kind]}::float8)`;
          }),
          sql`, `,
        );
        const { rows: inserted } = await tx.execute<{ id: string }>(sql`
          WITH incoming (id, name, "totalSpots", kind, pricing, "freeFirstMinutes", "maxStayMinutes",
                         "discRequired", "freeWindows", latitude, longitude, radius) AS (VALUES ${rows}),
          located AS (
            SELECT incoming.*,
                   ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography AS location
            FROM incoming
          )
          INSERT INTO parkings (id, name, "totalSpots", kind, pricing, "freeFirstMinutes", "maxStayMinutes",
                                "discRequired", "freeWindows", photos, latitude, longitude, location,
                                "addedById", "createdAt")
          SELECT id, name, "totalSpots", kind, pricing, "freeFirstMinutes", "maxStayMinutes",
                 "discRequired", "freeWindows", '{}', latitude, longitude, location,
                 ${SYSTEM_USER.id}, now()
          FROM located
          WHERE NOT EXISTS (
            SELECT 1 FROM parkings existing
            WHERE existing.id = located.id
               OR ST_DWithin(existing.location, located.location, located.radius)
          )
          RETURNING id
        `);
        const insertedIds = new Set(inserted.map((row) => row.id));
        for (const parking of batch) {
          (insertedIds.has(parking.id) ? report.inserted : report.skipped).push(
            parking.name,
          );
        }
      };

      const applyCorrection = async (correction: ParkingCorrection) => {
        const conditions = freeConditionsOf(correction);
        const windows =
          conditions.freeWindows.length > 0
            ? JSON.stringify(conditions.freeWindows)
            : null;
        const { rows: updated } = await tx.execute<{ id: string }>(sql`
          UPDATE parkings
          SET name = COALESCE(${correction.name ?? null}::text, name),
              pricing = ${conditions.pricing}::"ParkingPricing",
              "freeFirstMinutes" = ${conditions.freeFirstMinutes}::int,
              "maxStayMinutes" = ${conditions.maxStayMinutes}::int,
              "discRequired" = ${conditions.discRequired}::boolean,
              "freeWindows" = ${windows}::jsonb,
              "updatedAt" = now()
          WHERE id = ${correction.id} AND "addedById" = ${SYSTEM_USER.id}
          RETURNING id
        `);
        (updated.length > 0 ? report.corrected : report.notCorrected).push(
          correction.id,
        );
      };

      // Second pass over the file: places by batches, in file order (parkings first, see build_import.py).
      let batch: ImportedParking[] = [];
      for await (const record of source.records()) {
        if (record.type === 'parking') {
          batch.push(record.parking);
          if (batch.length === INSERT_BATCH) {
            await insertBatch(batch);
            batch = [];
          }
        } else {
          await insertBatch(batch);
          batch = [];
          await applyCorrection(record.correction);
        }
      }
      await insertBatch(batch);

      if (!options.apply) tx.rollback();
    });
  } catch (error) {
    if (!(error instanceof TransactionRollbackError)) throw error;
  }
  return report;
}
