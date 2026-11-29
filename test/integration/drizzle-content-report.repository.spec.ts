import { eq, sql } from 'drizzle-orm';
import { DrizzleContentReportRepository } from '../../src/infrastructure/orm/repositories/DrizzleContentReport.repository';
import {
  comments,
  contentReports,
  parkingPhotos,
  users,
} from '../../src/infrastructure/orm/drizzle/schema';
import { ContentReport } from '../../src/domain/entities/ContentReport';
import type { ContentReportTarget } from '../../src/domain/types/content-report.types';
import {
  createTestDatabase,
  TestDatabase,
} from './support/database/create-test-database';
import { resetDatabase } from './support/database/reset-database';
import { TestDataFactory } from './support/factories/test-data.factory';

describe('DrizzleContentReportRepository (integration)', () => {
  let testDb: TestDatabase;
  let factory: TestDataFactory;
  let repository: DrizzleContentReportRepository;
  let sequence = 0;

  const reportOn = (target: ContentReportTarget, reporterId: string) =>
    ContentReport.file({
      id: `report-${(sequence += 1)}`,
      reporterId,
      authorId: 'someone-else',
      target,
      reason: target.kind === 'parking' ? 'paying' : 'spam',
      at: new Date(),
    });

  const rows = () => testDb.drizzleService.db.select().from(contentReports);

  beforeAll(async () => {
    testDb = await createTestDatabase();
    factory = new TestDataFactory(testDb.drizzleService);
    repository = new DrizzleContentReportRepository(testDb.drizzleService);
  });

  afterEach(async () => {
    await resetDatabase(testDb.drizzleService);
  });

  afterAll(async () => {
    await testDb.stop();
  });

  it('stores a report on a parking, a comment and a photo', async () => {
    const reporter = await factory.user().create();
    const parking = await factory.parking().create();
    const comment = await factory.comment().forParking(parking.id).create();
    await testDb.drizzleService.db.insert(parkingPhotos).values({
      id: 'photo-1',
      parkingId: parking.id,
      url: 'https://example.com/a.jpg',
      addedById: parking.addedById,
    });

    expect(
      await repository.file(
        reportOn({ kind: 'parking', parkingId: parking.id }, reporter.id),
      ),
    ).toBe(true);
    expect(
      await repository.file(
        reportOn(
          { kind: 'comment', parkingId: parking.id, commentId: comment.id },
          reporter.id,
        ),
      ),
    ).toBe(true);
    expect(
      await repository.file(
        reportOn(
          { kind: 'photo', parkingId: parking.id, photoId: 'photo-1' },
          reporter.id,
        ),
      ),
    ).toBe(true);

    const stored = await rows();
    expect(stored).toHaveLength(3);
    expect(stored.every((row) => row.status === 'pending')).toBe(true);
  });

  it('refuses a second pending report by the same person on the same target', async () => {
    const reporter = await factory.user().create();
    const parking = await factory.parking().create();
    const target = { kind: 'parking', parkingId: parking.id } as const;

    await repository.file(reportOn(target, reporter.id));

    expect(await repository.file(reportOn(target, reporter.id))).toBe(false);
    expect(await rows()).toHaveLength(1);
  });

  it('accepts a new report once the previous one was handled', async () => {
    const reporter = await factory.user().create();
    const parking = await factory.parking().create();
    const target = { kind: 'parking', parkingId: parking.id } as const;
    await repository.file(reportOn(target, reporter.id));
    await testDb.drizzleService.db
      .update(contentReports)
      .set({ status: 'dismissed' });

    expect(await repository.file(reportOn(target, reporter.id))).toBe(true);
  });

  it('lets two different people report the same target', async () => {
    const [alice, bob] = [
      await factory.user().create(),
      await factory.user().create(),
    ];
    const parking = await factory.parking().create();
    const target = { kind: 'parking', parkingId: parking.id } as const;

    await repository.file(reportOn(target, alice.id));

    expect(await repository.file(reportOn(target, bob.id))).toBe(true);
  });

  it('refuses, in the database, a report on a comment and a photo at once', async () => {
    const reporter = await factory.user().create();
    const parking = await factory.parking().create();
    const comment = await factory.comment().forParking(parking.id).create();
    await testDb.drizzleService.db.insert(parkingPhotos).values({
      id: 'photo-1',
      parkingId: parking.id,
      url: 'https://example.com/a.jpg',
      addedById: parking.addedById,
    });

    await expect(
      testDb.drizzleService.db.execute(sql`
        INSERT INTO content_reports (id, "reporterId", "parkingId", "commentId", "photoId", reason)
        VALUES ('both', ${reporter.id}, ${parking.id}, ${comment.id}, 'photo-1', 'spam')
      `),
    ).rejects.toThrow();
  });

  it('removes the report when its comment is deleted', async () => {
    const reporter = await factory.user().create();
    const parking = await factory.parking().create();
    const comment = await factory.comment().forParking(parking.id).create();
    await repository.file(
      reportOn(
        { kind: 'comment', parkingId: parking.id, commentId: comment.id },
        reporter.id,
      ),
    );

    await testDb.drizzleService.db
      .delete(comments)
      .where(eq(comments.id, comment.id));

    expect(await rows()).toEqual([]);
  });

  it('creates the PlaceGratos account when it files the first system report', async () => {
    const parking = await factory.parking().create();

    expect(
      await repository.file(
        ContentReport.downvotedParking({
          id: 'system-1',
          parkingId: parking.id,
          at: new Date(),
        }),
      ),
    ).toBe(true);

    const [system] = await testDb.drizzleService.db
      .select()
      .from(users)
      .where(eq(users.id, 'system-placegratos'));
    expect(system?.username).toBe('PlaceGratos');
  });
});
