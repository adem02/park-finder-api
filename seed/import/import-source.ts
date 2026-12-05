import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';
import type {
  ImportFile,
  ImportedParking,
  ParkingCorrection,
} from './parkings-import';

/**
 * Where the import reads its places from. Files prepared by parkings-data/scripts/build_import.py are
 * compressed NDJSON (`<zone>-gratuits.ndjson.gz`): one JSON object per line, read as a stream, so a file
 * is never held in memory whole. The first line describes the file:
 *
 *   {"type": "meta", "city": "Nantes", "licence": "…", "collectedAt": "2026-12-05", …}
 *   {"type": "parking", "id": "osm-way-1", "name": "…", "totalSpots": 12, "latitude": …, "longitude": …}
 *   {"type": "correction", "id": "osm-way-2", "pricing": "partial", "freeFirstMinutes": 120, …}
 *
 * The first-generation files (`reims-free-parkings.json`, a single JSON object) are still read.
 */
export interface ImportMeta {
  city: string;
  licence: string;
  [key: string]: unknown;
}

export type ImportRecord =
  | { type: 'parking'; parking: ImportedParking }
  | { type: 'correction'; correction: ParkingCorrection };

export interface ImportSource {
  /** For messages: the file path, or a label for an in-memory source. */
  readonly label: string;
  meta(): Promise<ImportMeta>;
  /** Every place and correction, in file order. Can be read again (each call starts over). */
  records(): AsyncIterable<ImportRecord>;
}

/** An in-memory import file (tests, first-generation JSON files) as a source. */
export function sourceFromImportFile(
  data: ImportFile,
  label = data.city,
): ImportSource {
  const records: ImportRecord[] = [
    ...(data.parkings ?? []).map(
      (parking): ImportRecord => ({ type: 'parking', parking }),
    ),
    ...(data.corrections ?? []).map(
      (correction): ImportRecord => ({ type: 'correction', correction }),
    ),
  ];
  return {
    label,
    meta: () => Promise.resolve({ city: data.city, licence: data.licence }),
    async *records() {
      for (const record of records) yield await Promise.resolve(record);
    },
  };
}

async function* ndjsonLines(path: string): AsyncIterable<{
  line: number;
  value: Record<string, unknown>;
}> {
  const input = createReadStream(path).pipe(createGunzip());
  const lines = createInterface({ input, crlfDelay: Infinity });
  let line = 0;
  for await (const text of lines) {
    line += 1;
    if (text.trim() === '') continue;
    try {
      yield { line, value: JSON.parse(text) as Record<string, unknown> };
    } catch {
      throw new Error(`${path}, ligne ${line} : JSON invalide.`);
    }
  }
}

function ndjsonSource(path: string): ImportSource {
  return {
    label: path,
    async meta() {
      for await (const { line, value } of ndjsonLines(path)) {
        if (value.type !== 'meta') {
          throw new Error(
            `${path}, ligne ${line} : la première ligne doit être {"type": "meta", …}.`,
          );
        }
        const meta: Record<string, unknown> = { ...value };
        delete meta.type;
        return meta as ImportMeta;
      }
      throw new Error(`${path} : fichier vide.`);
    },
    async *records() {
      for await (const { line, value } of ndjsonLines(path)) {
        const { type, ...fields } = value;
        if (type === 'meta') continue;
        if (type === 'parking') {
          yield {
            type: 'parking',
            parking: fields as unknown as ImportedParking,
          };
        } else if (type === 'correction') {
          yield {
            type: 'correction',
            correction: fields as unknown as ParkingCorrection,
          };
        } else {
          throw new Error(
            `${path}, ligne ${line} : type inconnu (${String(type)}).`,
          );
        }
      }
    },
  };
}

/** Opens an import file: compressed NDJSON (`.ndjson.gz`) as a stream, or a first-generation `.json`. */
export async function openImportSource(path: string): Promise<ImportSource> {
  if (path.endsWith('.ndjson.gz')) return ndjsonSource(path);
  if (path.endsWith('.json')) {
    const data = JSON.parse(await readFile(path, 'utf8')) as ImportFile;
    return sourceFromImportFile(data, path);
  }
  throw new Error(`${path} : format inconnu (attendu .ndjson.gz ou .json).`);
}
