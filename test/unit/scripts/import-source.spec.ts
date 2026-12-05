import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import {
  ImportRecord,
  openImportSource,
} from '../../../seed/import/import-source';
import { validateImportSource } from '../../../seed/import/parkings-import';

const dir = mkdtempSync(join(tmpdir(), 'import-source-'));

const ndjsonGz = (name: string, lines: unknown[]): string => {
  const path = join(dir, name);
  writeFileSync(
    path,
    gzipSync(lines.map((line) => JSON.stringify(line)).join('\n') + '\n'),
  );
  return path;
};

const META = { type: 'meta', city: 'Nantes', licence: 'Licence Ouverte' };
const PARKING = {
  type: 'parking',
  id: 'osm-way-1',
  name: 'Parking rue de Strasbourg',
  totalSpots: 12,
  latitude: 47.2,
  longitude: -1.55,
};
const CORRECTION = {
  type: 'correction',
  id: 'osm-way-2',
  pricing: 'partial',
  freeFirstMinutes: 30,
};

const collect = async (records: AsyncIterable<ImportRecord>) => {
  const out: ImportRecord[] = [];
  for await (const record of records) out.push(record);
  return out;
};

describe('openImportSource', () => {
  it('should read a compressed NDJSON file as a stream, and again on a second pass', async () => {
    const source = await openImportSource(
      ndjsonGz('a.ndjson.gz', [META, PARKING, CORRECTION]),
    );

    expect(await source.meta()).toEqual({
      city: 'Nantes',
      licence: 'Licence Ouverte',
    });
    const first = await collect(source.records());
    expect(
      first.map((record) =>
        record.type === 'parking' ? record.parking.id : record.correction.id,
      ),
    ).toEqual(['osm-way-1', 'osm-way-2']);
    expect(first.map((record) => record.type)).toEqual([
      'parking',
      'correction',
    ]);
    expect(await collect(source.records())).toEqual(first);
  });

  it('should validate a source place by place, counting places and corrections', async () => {
    const source = await openImportSource(
      ndjsonGz('b.ndjson.gz', [META, PARKING, CORRECTION]),
    );

    await expect(validateImportSource(source)).resolves.toEqual({
      parkings: 1,
      corrections: 1,
    });
  });

  it('should refuse a file without a meta line, an unknown line type or an unknown format', async () => {
    const noMeta = await openImportSource(ndjsonGz('c.ndjson.gz', [PARKING]));
    const unknown = await openImportSource(
      ndjsonGz('d.ndjson.gz', [META, { type: 'garage' }]),
    );

    await expect(noMeta.meta()).rejects.toThrow(/première ligne/);
    await expect(collect(unknown.records())).rejects.toThrow(/type inconnu/);
    await expect(openImportSource(join(dir, 'e.csv'))).rejects.toThrow(
      /format inconnu/,
    );
  });

  it('should find two places of the file closer than the duplicate radius', async () => {
    const source = await openImportSource(
      ndjsonGz('f.ndjson.gz', [
        META,
        PARKING,
        { ...PARKING, id: 'osm-way-3', latitude: 47.2002 },
      ]),
    );

    await expect(validateImportSource(source)).rejects.toThrow(
      /à moins de 50 m/,
    );
  });
});
