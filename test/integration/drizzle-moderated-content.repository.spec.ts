import { eq } from 'drizzle-orm';
import { DrizzleModeratedContentRepository } from '../../src/infrastructure/orm/repositories/DrizzleModeratedContent.repository';
import { DrizzleCommentRepository } from '../../src/infrastructure/orm/repositories/DrizzleComment.repository';
import { DrizzleParkingPhotoRepository } from '../../src/infrastructure/orm/repositories/DrizzleParkingPhoto.repository';
import { DrizzleContentReportRepository } from '../../src/infrastructure/orm/repositories/DrizzleContentReport.repository';
import { DrizzleParkingRepository } from '../../src/infrastructure/orm/repositories/DrizzleParking.repository';
import {
  comments,
  contentReports,
  parkingPhotos,
  parkings,
} from '../../src/infrastructure/orm/drizzle/schema';
import { ModerationDecisionVO } from '../../src/domain/value-objects/ModerationDecision.vo';
import { ActorVO } from '../../src/domain/value-objects/Actor.vo';
import { RoleVO } from '../../src/domain/value-objects/Role.vo';
import type { ContentViewer } from '../../src/domain/types/content-moderation.types';
import {
  createTestDatabase,
  TestDatabase,
} from './support/database/create-test-database';
import { resetDatabase } from './support/database/reset-database';
import { TestDataFactory } from './support/factories/test-data.factory';

const PUBLIC: ContentViewer = { userId: null, seesHidden: false };
const TEAM: ContentViewer = { userId: 'someone-in-the-team', seesHidden: true };

describe('Moderated content: hide, restore, and what readers see (integration)', () => {
  let testDb: TestDatabase;
  let factory: TestDataFactory;
  let contents: DrizzleModeratedContentRepository;
  let commentsRepo: DrizzleCommentRepository;
  let photosRepo: DrizzleParkingPhotoRepository;
  let reportsRepo: DrizzleContentReportRepository;

  const decisionBy = (moderatorId: string) =>
    ModerationDecisionVO.forContentItem({
      actor: ActorVO.create(moderatorId, RoleVO.create('moderator')),
      reason: 'spam',
      note: 'Publicité',
      at: new Date(),
    });

  /** A parking showing these photos (ledger rows + display list), all posted by `authorId`. */
  const parkingWithPhotos = async (authorId: string, urls: string[]) => {
    const parking = await factory.parking().addedBy(authorId).create();
    for (const [index, url] of urls.entries()) {
      await testDb.drizzleService.db.insert(parkingPhotos).values({
        id: `photo-${index + 1}`,
        parkingId: parking.id,
        url,
        addedById: authorId,
      });
    }
    await testDb.drizzleService.db
      .update(parkings)
      .set({ photos: urls })
      .where(eq(parkings.id, parking.id));
    return parking;
  };

  const displayList = async (parkingId: string) =>
    (
      await testDb.drizzleService.db
        .select({ photos: parkings.photos })
        .from(parkings)
        .where(eq(parkings.id, parkingId))
    )[0]?.photos;

  beforeAll(async () => {
    testDb = await createTestDatabase();
    factory = new TestDataFactory(testDb.drizzleService);
    contents = new DrizzleModeratedContentRepository(testDb.drizzleService);
    commentsRepo = new DrizzleCommentRepository(testDb.drizzleService);
    photosRepo = new DrizzleParkingPhotoRepository(testDb.drizzleService);
    reportsRepo = new DrizzleContentReportRepository(testDb.drizzleService);
  });

  afterEach(async () => {
    await resetDatabase(testDb.drizzleService);
  });

  afterAll(async () => {
    await testDb.stop();
  });

  describe('comments', () => {
    it('hides a visible comment once, keeping the decision with it, then restores it', async () => {
      const moderator = await factory.user().create();
      const comment = await factory.comment().create();
      const target = { kind: 'comment', commentId: comment.id } as const;

      expect(
        await contents.applyDecision(target, decisionBy(moderator.id)),
      ).toBe(true);
      expect(
        await contents.applyDecision(target, decisionBy(moderator.id)),
      ).toBe(false);

      const found = await contents.find(target);
      expect(found?.authorId).toBe(comment.authorId);
      expect(found?.decision).toMatchObject({
        decidedBy: moderator.id,
        decidedByRole: 'moderator',
        reason: 'spam',
        note: 'Publicité',
      });

      expect(await contents.undoDecision(target, 3)).toBe('undone');
      expect(await contents.undoDecision(target, 3)).toBe('not_moderated');
      expect((await contents.find(target))?.decision).toBeNull();
    });

    it('lets only one of two simultaneous hidings win', async () => {
      const moderator = await factory.user().create();
      const comment = await factory.comment().create();
      const target = { kind: 'comment', commentId: comment.id } as const;

      const results = await Promise.all([
        contents.applyDecision(target, decisionBy(moderator.id)),
        contents.applyDecision(target, decisionBy(moderator.id)),
      ]);

      expect(results.sort()).toEqual([false, true]);
    });

    it('refuses in the database a hidden comment without its decision (CHECK)', async () => {
      const comment = await factory.comment().create();

      await expect(
        testDb.drizzleService.db
          .update(comments)
          .set({ status: 'hidden' })
          .where(eq(comments.id, comment.id)),
      ).rejects.toThrow();
    });

    it('shows a hidden comment to its author and the team, not to the public', async () => {
      const moderator = await factory.user().create();
      const author = await factory.user().create();
      const parking = await factory.parking().create();
      const hidden = await factory
        .comment()
        .forParking(parking.id)
        .writtenBy(author.id)
        .withContent('masqué')
        .create();
      await factory
        .comment()
        .forParking(parking.id)
        .withContent('visible')
        .create();
      await contents.applyDecision(
        { kind: 'comment', commentId: hidden.id },
        decisionBy(moderator.id),
      );

      const contentsFor = async (viewer: ContentViewer) =>
        (await commentsRepo.findPageByParkingId(parking.id, null, 10, viewer))
          .map((comment) => comment.content)
          .sort();

      expect(await contentsFor(PUBLIC)).toEqual(['visible']);
      expect(
        await contentsFor({ userId: 'someone-else', seesHidden: false }),
      ).toEqual(['visible']);
      expect(
        await contentsFor({ userId: author.id, seesHidden: false }),
      ).toEqual(['masqué', 'visible']);
      expect(await contentsFor(TEAM)).toEqual(['masqué', 'visible']);

      const recent = await commentsRepo.findRecentByParkingId(
        parking.id,
        10,
        PUBLIC,
      );
      expect(recent.map((comment) => comment.content)).toEqual(['visible']);
      const [own] = (
        await commentsRepo.findRecentByParkingId(parking.id, 10, {
          userId: author.id,
          seesHidden: false,
        })
      ).filter((comment) => comment.isHidden());
      expect(own.moderation?.reason).toBe('spam');
    });
  });

  describe('photos (decisions.md A6)', () => {
    it('takes a hidden photo out of the display list and puts it back on restore', async () => {
      const moderator = await factory.user().create();
      const author = await factory.user().create();
      const parking = await parkingWithPhotos(author.id, ['a.jpg', 'b.jpg']);
      const target = { kind: 'photo', photoId: 'photo-1' } as const;

      expect(
        await contents.applyDecision(target, decisionBy(moderator.id)),
      ).toBe(true);
      expect(await displayList(parking.id)).toEqual(['b.jpg']);

      expect(await contents.undoDecision(target, 3)).toBe('undone');
      expect(await displayList(parking.id)).toEqual(['b.jpg', 'a.jpg']);
    });

    it('refuses to restore when the parking already shows the maximum', async () => {
      const moderator = await factory.user().create();
      const author = await factory.user().create();
      const parking = await parkingWithPhotos(author.id, ['a.jpg', 'b.jpg']);
      const target = { kind: 'photo', photoId: 'photo-1' } as const;
      await contents.applyDecision(target, decisionBy(moderator.id));
      // Meanwhile, two new photos fill the parking up to 3.
      for (const url of ['c.jpg', 'd.jpg']) {
        await testDb.drizzleService.db.insert(parkingPhotos).values({
          id: `photo-${url}`,
          parkingId: parking.id,
          url,
          addedById: author.id,
        });
      }
      await testDb.drizzleService.db
        .update(parkings)
        .set({ photos: ['b.jpg', 'c.jpg', 'd.jpg'] })
        .where(eq(parkings.id, parking.id));

      expect(await contents.undoDecision(target, 3)).toBe('no_room');
      expect((await contents.find(target))?.decision).not.toBeNull();
      expect(await displayList(parking.id)).toEqual([
        'b.jpg',
        'c.jpg',
        'd.jpg',
      ]);
    });

    it('shows a hidden photo to its author and the team only, last in order', async () => {
      const moderator = await factory.user().create();
      const author = await factory.user().create();
      const parking = await parkingWithPhotos(author.id, ['a.jpg', 'b.jpg']);
      await contents.applyDecision(
        { kind: 'photo', photoId: 'photo-1' },
        decisionBy(moderator.id),
      );

      const urlsFor = async (viewer: ContentViewer) =>
        (await photosRepo.findByParkingId(parking.id, viewer)).map(
          (photo) => photo.url,
        );

      expect(await urlsFor(PUBLIC)).toEqual(['b.jpg']);
      expect(await urlsFor({ userId: author.id, seesHidden: false })).toEqual([
        'b.jpg',
        'a.jpg',
      ]);
      expect(await urlsFor(TEAM)).toEqual(['b.jpg', 'a.jpg']);
      const hidden = await photosRepo.findById('photo-1');
      expect(hidden?.moderation?.reason).toBe('spam');
    });
  });

  describe('parkings ("à vérifier")', () => {
    const flagBy = (moderatorId: string) =>
      ModerationDecisionVO.forKind('parking', {
        actor: ActorVO.create(moderatorId, RoleVO.create('moderator')),
        reason: 'paying',
        note: 'Panneau payant',
        at: new Date(),
      });

    it('marks a parking once, keeps it readable with its decision, then unmarks it', async () => {
      const moderator = await factory.user().create();
      const parking = await factory.parking().create();
      const target = { kind: 'parking', parkingId: parking.id } as const;
      const parkingRepo = new DrizzleParkingRepository(testDb.drizzleService);

      expect(await contents.applyDecision(target, flagBy(moderator.id))).toBe(
        true,
      );
      expect(await contents.applyDecision(target, flagBy(moderator.id))).toBe(
        false,
      );

      const read = await parkingRepo.findById(parking.id);
      expect(read?.isToVerify()).toBe(true);
      expect(read?.verification).toMatchObject({
        reason: 'paying',
        note: 'Panneau payant',
      });
      expect((await contents.find(target))?.authorId).toBe(parking.addedById);

      expect(await contents.undoDecision(target, 3)).toBe('undone');
      expect(await contents.undoDecision(target, 3)).toBe('not_moderated');
      expect((await parkingRepo.findById(parking.id))?.isToVerify()).toBe(
        false,
      );
    });

    it('refuses in the database a parking "hidden", or "à vérifier" without its decision (CHECK)', async () => {
      const parking = await factory.parking().create();
      const setStatus = (status: 'hidden' | 'to_verify') =>
        testDb.drizzleService.db
          .update(parkings)
          .set({ status })
          .where(eq(parkings.id, parking.id));

      await expect(setStatus('hidden')).rejects.toThrow();
      await expect(setStatus('to_verify')).rejects.toThrow();
    });
  });

  describe('closePending', () => {
    it('closes as actioned only the pending reports about that content', async () => {
      const moderator = await factory.user().create();
      const reporter = await factory.user().create();
      const parking = await factory.parking().create();
      const comment = await factory.comment().forParking(parking.id).create();
      const insert = (
        id: string,
        commentId: string | null,
        status: 'pending' | 'dismissed',
      ) =>
        testDb.drizzleService.db.insert(contentReports).values({
          id,
          reporterId: reporter.id,
          parkingId: parking.id,
          commentId,
          reason: commentId ? 'spam' : 'paying',
          status,
        });
      await insert('on-comment', comment.id, 'pending');
      await insert('on-comment-old', comment.id, 'dismissed');
      await insert('on-parking', null, 'pending');

      const closed = await reportsRepo.closePending(
        { kind: 'comment', parkingId: parking.id, commentId: comment.id },
        moderator.id,
        new Date(),
      );

      expect(closed).toBe(1);
      const statusOf = async (id: string) =>
        (
          await testDb.drizzleService.db
            .select({ status: contentReports.status })
            .from(contentReports)
            .where(eq(contentReports.id, id))
        )[0]?.status;
      expect(await statusOf('on-comment')).toBe('actioned');
      expect(await statusOf('on-comment-old')).toBe('dismissed');
      expect(await statusOf('on-parking')).toBe('pending');
    });
  });
});
