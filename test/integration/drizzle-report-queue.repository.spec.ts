import { eq } from 'drizzle-orm';
import { DrizzleContentReportRepository } from '../../src/infrastructure/orm/repositories/DrizzleContentReport.repository';
import {
  contentReports,
  parkingPhotos,
} from '../../src/infrastructure/orm/drizzle/schema';
import { SYSTEM_USER } from '../../src/domain/constants/user.constants';
import type { ReportQueueScope } from '../../src/domain/types/content-report.types';
import type { StoredRole } from '../../src/domain/types/role.types';
import {
  createTestDatabase,
  TestDatabase,
} from './support/database/create-test-database';
import { resetDatabase } from './support/database/reset-database';
import { TestDataFactory } from './support/factories/test-data.factory';

const MODERATOR_SCOPE: ReportQueueScope = {
  actionableAuthorRoles: ['user'],
  readOnlyAuthorRoles: [],
};
const SUPER_ADMIN_SCOPE: ReportQueueScope = {
  actionableAuthorRoles: ['user', 'moderator', 'admin'],
  readOnlyAuthorRoles: ['super_admin'],
};
const minutesAgo = (minutes: number) =>
  new Date(Date.now() - minutes * 60 * 1000);

describe('DrizzleContentReportRepository: moderation queue (integration)', () => {
  let testDb: TestDatabase;
  let factory: TestDataFactory;
  let repository: DrizzleContentReportRepository;
  let sequence = 0;

  /** A report row as it would be after filing (or handling), with a chosen date. */
  const report = async (input: {
    reporterId: string;
    parkingId: string;
    commentId?: string;
    photoId?: string;
    reason?: 'paying' | 'spam' | 'downvoted';
    minutesAgo: number;
    status?: 'pending' | 'dismissed';
  }) => {
    const id = `report-${(sequence += 1)}`;
    await testDb.drizzleService.db.insert(contentReports).values({
      id,
      reporterId: input.reporterId,
      parkingId: input.parkingId,
      commentId: input.commentId ?? null,
      photoId: input.photoId ?? null,
      reason:
        input.reason ?? (input.commentId || input.photoId ? 'spam' : 'paying'),
      status: input.status ?? 'pending',
      createdAt: minutesAgo(input.minutesAgo),
    });
    return id;
  };

  const userWithRole = async (role: StoredRole | null, username: string) => {
    const user = await factory.user().withUsername(username).create();
    if (role) await factory.userRole().forUser(user.id).withRole(role).create();
    return user;
  };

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

  describe('findQueue', () => {
    it('groups pending reports per content, the content with the oldest report first', async () => {
      const author = await userWithRole(null, 'auteur');
      const reporterA = await userWithRole(null, 'voisinA');
      const reporterB = await userWithRole(null, 'voisinB');
      const parking = await factory
        .parking()
        .withName('Parking Erlon')
        .addedBy(author.id)
        .create();
      const comment = await factory
        .comment()
        .forParking(parking.id)
        .writtenBy(author.id)
        .withContent('Texte signalé')
        .create();
      await testDb.drizzleService.db.insert(parkingPhotos).values({
        id: 'photo-1',
        parkingId: parking.id,
        url: 'https://cdn.test/photo.jpg',
        addedById: author.id,
      });

      await report({
        reporterId: reporterA.id,
        parkingId: parking.id,
        minutesAgo: 10,
      });
      await report({
        reporterId: reporterA.id,
        parkingId: parking.id,
        commentId: comment.id,
        minutesAgo: 30,
      });
      await report({
        reporterId: reporterB.id,
        parkingId: parking.id,
        commentId: comment.id,
        minutesAgo: 5,
      });
      await report({
        reporterId: reporterB.id,
        parkingId: parking.id,
        photoId: 'photo-1',
        minutesAgo: 20,
      });

      const queue = await repository.findQueue(MODERATOR_SCOPE, null, 10);

      expect(queue.map((content) => content.target.kind)).toEqual([
        'comment',
        'photo',
        'parking',
      ]);
      const [onComment, onPhoto] = queue;
      expect(onComment).toMatchObject({
        parkingName: 'Parking Erlon',
        commentContent: 'Texte signalé',
        photoUrl: null,
        author: { id: author.id, username: 'auteur' },
      });
      expect(onComment.author.role.name).toBe('user');
      expect(onComment.reports.map((r) => r.reporter.username)).toEqual([
        'voisinA',
        'voisinB',
      ]);
      expect(onPhoto.photoUrl).toBe('https://cdn.test/photo.jpg');
    });

    it('leaves out reports already handled, and contents with none pending', async () => {
      const reporter = await userWithRole(null, 'voisin');
      const handled = await factory.parking().create();
      const mixed = await factory.parking().create();
      await report({
        reporterId: reporter.id,
        parkingId: handled.id,
        minutesAgo: 50,
        status: 'dismissed',
      });
      const pendingId = await report({
        reporterId: reporter.id,
        parkingId: mixed.id,
        minutesAgo: 40,
      });

      const queue = await repository.findQueue(MODERATOR_SCOPE, null, 10);

      expect(queue.map((content) => content.target.parkingId)).toEqual([
        mixed.id,
      ]);
      expect(queue[0].reports.map((r) => r.id)).toEqual([pendingId]);
    });

    it('keeps only contents whose author’s role is in the scope', async () => {
      const reporter = await userWithRole(null, 'voisin');
      const byUser = await factory
        .parking()
        .addedBy((await userWithRole(null, 'u')).id)
        .create();
      const byModerator = await factory
        .parking()
        .addedBy((await userWithRole('moderator', 'm')).id)
        .create();
      const bySuperAdmin = await factory
        .parking()
        .addedBy((await userWithRole('super_admin', 's')).id)
        .create();
      for (const [parking, minutes] of [
        [byUser, 30],
        [byModerator, 20],
        [bySuperAdmin, 10],
      ] as const) {
        await report({
          reporterId: reporter.id,
          parkingId: parking.id,
          minutesAgo: minutes,
        });
      }

      const forModerator = await repository.findQueue(
        MODERATOR_SCOPE,
        null,
        10,
      );
      const forSuperAdmin = await repository.findQueue(
        SUPER_ADMIN_SCOPE,
        null,
        10,
      );

      expect(forModerator.map((c) => c.target.parkingId)).toEqual([byUser.id]);
      expect(forSuperAdmin.map((c) => c.target.parkingId)).toEqual([
        byUser.id,
        byModerator.id,
        bySuperAdmin.id,
      ]);
      expect(forSuperAdmin[2].author.role.name).toBe('super_admin');
    });

    it('treats the system account as a plain user (rule 12)', async () => {
      const parking = await factory.parking().addedBy(SYSTEM_USER.id).create();
      await report({
        reporterId: SYSTEM_USER.id,
        parkingId: parking.id,
        reason: 'downvoted',
        minutesAgo: 5,
      });

      const [content] = await repository.findQueue(MODERATOR_SCOPE, null, 10);

      expect(content.author).toMatchObject({
        id: SYSTEM_USER.id,
        username: 'PlaceGratos',
      });
      expect(content.reports[0].reporter.id).toBe(SYSTEM_USER.id);
    });

    it('returns nothing for an empty scope', async () => {
      const reporter = await userWithRole(null, 'voisin');
      const parking = await factory.parking().create();
      await report({
        reporterId: reporter.id,
        parkingId: parking.id,
        minutesAgo: 5,
      });

      expect(
        await repository.findQueue(
          { actionableAuthorRoles: [], readOnlyAuthorRoles: [] },
          null,
          10,
        ),
      ).toEqual([]);
    });

    it('pages with a keyset cursor, without skipping or repeating a content', async () => {
      const reporter = await userWithRole(null, 'voisin');
      const parkings: string[] = [];
      for (const minutes of [30, 20, 10]) {
        const parking = await factory.parking().create();
        await report({
          reporterId: reporter.id,
          parkingId: parking.id,
          minutesAgo: minutes,
        });
        parkings.push(parking.id);
      }

      const first = await repository.findQueue(MODERATOR_SCOPE, null, 2);
      const last = first[1];
      const second = await repository.findQueue(
        MODERATOR_SCOPE,
        {
          oldestReportedAt: last.oldestReportedAt,
          parkingId: last.target.parkingId,
          commentId: null,
          photoId: null,
        },
        2,
      );

      expect([...first, ...second].map((c) => c.target.parkingId)).toEqual(
        parkings,
      );
    });
  });

  describe('countPendingContents', () => {
    it('counts contents (not reports) whose author’s role is given', async () => {
      const reporterA = await userWithRole(null, 'a');
      const reporterB = await userWithRole(null, 'b');
      const byUser = await factory.parking().create();
      const byModerator = await factory
        .parking()
        .addedBy((await userWithRole('moderator', 'm')).id)
        .create();
      await report({
        reporterId: reporterA.id,
        parkingId: byUser.id,
        minutesAgo: 5,
      });
      await report({
        reporterId: reporterB.id,
        parkingId: byUser.id,
        minutesAgo: 4,
      });
      await report({
        reporterId: reporterA.id,
        parkingId: byModerator.id,
        minutesAgo: 3,
      });

      expect(await repository.countPendingContents(['user'])).toBe(1);
      expect(await repository.countPendingContents(['user', 'moderator'])).toBe(
        2,
      );
      expect(await repository.countPendingContents([])).toBe(0);
    });
  });

  describe('findTargetsOf and dismiss', () => {
    it('finds each distinct content of the reports, with its author’s role', async () => {
      const moderator = await userWithRole('moderator', 'm');
      const reporter = await userWithRole(null, 'voisin');
      const parking = await factory.parking().create();
      const comment = await factory
        .comment()
        .forParking(parking.id)
        .writtenBy(moderator.id)
        .create();
      const r1 = await report({
        reporterId: reporter.id,
        parkingId: parking.id,
        commentId: comment.id,
        minutesAgo: 5,
      });
      const r2 = await report({
        reporterId: reporter.id,
        parkingId: parking.id,
        minutesAgo: 4,
      });

      const one = await repository.findTargetsOf([r1]);
      const two = await repository.findTargetsOf([r1, r2]);

      expect(one).toHaveLength(1);
      expect(one[0].target).toEqual({
        kind: 'comment',
        parkingId: parking.id,
        commentId: comment.id,
      });
      expect(one[0].author.id).toBe(moderator.id);
      expect(one[0].author.role.name).toBe('moderator');
      expect(two).toHaveLength(2);
      expect(await repository.findTargetsOf(['unknown'])).toEqual([]);
    });

    it('dismisses only pending reports of that content, once', async () => {
      const handler = await userWithRole('moderator', 'm');
      const reporterA = await userWithRole(null, 'a');
      const reporterB = await userWithRole(null, 'b');
      const parking = await factory.parking().create();
      const other = await factory.parking().create();
      const pending = await report({
        reporterId: reporterA.id,
        parkingId: parking.id,
        minutesAgo: 5,
      });
      const done = await report({
        reporterId: reporterB.id,
        parkingId: parking.id,
        minutesAgo: 6,
        status: 'dismissed',
      });
      const elsewhere = await report({
        reporterId: reporterA.id,
        parkingId: other.id,
        minutesAgo: 4,
      });
      const target = { kind: 'parking', parkingId: parking.id } as const;
      const at = new Date();

      const first = await repository.dismiss(
        target,
        [pending, done, elsewhere],
        handler.id,
        at,
      );
      const second = await repository.dismiss(
        target,
        [pending],
        handler.id,
        at,
      );

      expect(first).toEqual([pending]);
      expect(second).toEqual([]);
      const [row] = await testDb.drizzleService.db
        .select()
        .from(contentReports)
        .where(eq(contentReports.id, pending));
      expect(row).toMatchObject({
        status: 'dismissed',
        handledById: handler.id,
      });
      const [untouched] = await testDb.drizzleService.db
        .select()
        .from(contentReports)
        .where(eq(contentReports.id, elsewhere));
      expect(untouched.status).toBe('pending');
    });

    it('lets only one of two simultaneous dismissals win', async () => {
      const handlerA = await userWithRole('moderator', 'ma');
      const handlerB = await userWithRole('moderator', 'mb');
      const reporter = await userWithRole(null, 'voisin');
      const parking = await factory.parking().create();
      const id = await report({
        reporterId: reporter.id,
        parkingId: parking.id,
        minutesAgo: 5,
      });
      const target = { kind: 'parking', parkingId: parking.id } as const;

      const results = await Promise.all([
        repository.dismiss(target, [id], handlerA.id, new Date()),
        repository.dismiss(target, [id], handlerB.id, new Date()),
      ]);

      expect(results.map((ids) => ids.length).sort()).toEqual([0, 1]);
    });
  });
});
