import { Injectable } from '@nestjs/common';
import { and, eq, ne, sql } from 'drizzle-orm';
import type {
  ModeratedContent,
  ModeratedContentRepository,
  UndoOutcome,
} from '../../../application/gateway';
import type { ModeratableTarget } from '../../../domain/types/content-moderation.types';
import type { ModerationDecisionVO } from '../../../domain/value-objects/ModerationDecision.vo';
import { DrizzleService } from '../drizzle/Drizzle.service';
import { comments, parkingPhotos, parkings } from '../drizzle/schema';
import { ModerationDecisionMapper } from '../mapper/ModerationDecision.mapper';

@Injectable()
export class DrizzleModeratedContentRepository implements ModeratedContentRepository {
  constructor(private readonly drizzleService: DrizzleService) {}

  async find(target: ModeratableTarget): Promise<ModeratedContent | null> {
    const { db } = this.drizzleService;
    switch (target.kind) {
      case 'comment': {
        const [row] = await db
          .select()
          .from(comments)
          .where(eq(comments.id, target.commentId))
          .limit(1);
        return row
          ? {
              target: {
                kind: 'comment',
                parkingId: row.parkingId,
                commentId: row.id,
              },
              authorId: row.authorId,
              decision: ModerationDecisionMapper.toDomain(row),
            }
          : null;
      }
      case 'photo': {
        const [row] = await db
          .select()
          .from(parkingPhotos)
          .where(eq(parkingPhotos.id, target.photoId))
          .limit(1);
        return row
          ? {
              target: {
                kind: 'photo',
                parkingId: row.parkingId,
                photoId: row.id,
              },
              authorId: row.addedById,
              decision: ModerationDecisionMapper.toDomain(row),
            }
          : null;
      }
      case 'parking': {
        const [row] = await db
          .select()
          .from(parkings)
          .where(eq(parkings.id, target.parkingId))
          .limit(1);
        return row
          ? {
              target: { kind: 'parking', parkingId: row.id },
              authorId: row.addedById,
              decision: ModerationDecisionMapper.toDomain(row),
            }
          : null;
      }
    }
  }

  async applyDecision(
    target: ModeratableTarget,
    decision: ModerationDecisionVO,
  ): Promise<boolean> {
    const { db } = this.drizzleService;
    switch (target.kind) {
      case 'comment': {
        const hidden = await db
          .update(comments)
          .set(ModerationDecisionMapper.decidedBy(decision))
          .where(
            and(
              eq(comments.id, target.commentId),
              eq(comments.status, 'visible'),
            ),
          )
          .returning({ id: comments.id });
        return hidden.length > 0;
      }
      case 'parking': {
        // "À vérifier": the parking stays everywhere, with a banner (decisions.md, PR 7b).
        const flagged = await db
          .update(parkings)
          .set(ModerationDecisionMapper.decidedBy(decision, 'to_verify'))
          .where(
            and(
              eq(parkings.id, target.parkingId),
              eq(parkings.status, 'visible'),
            ),
          )
          .returning({ id: parkings.id });
        return flagged.length > 0;
      }
      case 'photo':
        // decisions.md A6: the photo leaves the parking's display list, so every reader of that
        // list stays right without knowing about moderation.
        return db.transaction(async (tx) => {
          const [photo] = await tx
            .update(parkingPhotos)
            .set(ModerationDecisionMapper.decidedBy(decision))
            .where(
              and(
                eq(parkingPhotos.id, target.photoId),
                eq(parkingPhotos.status, 'visible'),
              ),
            )
            .returning({
              parkingId: parkingPhotos.parkingId,
              url: parkingPhotos.url,
            });
          if (!photo) return false;

          await tx
            .update(parkings)
            .set({
              photos: sql`array_remove(${parkings.photos}, ${photo.url})`,
            })
            .where(eq(parkings.id, photo.parkingId));
          return true;
        });
    }
  }

  async undoDecision(
    target: ModeratableTarget,
    maxVisiblePhotos: number,
  ): Promise<UndoOutcome> {
    const { db } = this.drizzleService;
    switch (target.kind) {
      case 'comment': {
        const undone = await db
          .update(comments)
          .set(ModerationDecisionMapper.visible())
          .where(
            and(
              eq(comments.id, target.commentId),
              eq(comments.status, 'hidden'),
            ),
          )
          .returning({ id: comments.id });
        return undone.length > 0 ? 'undone' : 'not_moderated';
      }
      case 'parking': {
        const undone = await db
          .update(parkings)
          .set(ModerationDecisionMapper.visible())
          .where(
            and(
              eq(parkings.id, target.parkingId),
              eq(parkings.status, 'to_verify'),
            ),
          )
          .returning({ id: parkings.id });
        return undone.length > 0 ? 'undone' : 'not_moderated';
      }
      case 'photo':
        return this.restorePhoto(target.photoId, maxVisiblePhotos);
    }
  }

  async findDecidedContentsOf(authorId: string): Promise<ModeratedContent[]> {
    const { db } = this.drizzleService;
    const [commentRows, photoRows, parkingRows] = await Promise.all([
      db
        .select()
        .from(comments)
        .where(
          and(eq(comments.authorId, authorId), ne(comments.status, 'visible')),
        ),
      db
        .select()
        .from(parkingPhotos)
        .where(
          and(
            eq(parkingPhotos.addedById, authorId),
            ne(parkingPhotos.status, 'visible'),
          ),
        ),
      db
        .select()
        .from(parkings)
        .where(
          and(eq(parkings.addedById, authorId), ne(parkings.status, 'visible')),
        ),
    ]);

    const contents: ModeratedContent[] = [
      ...commentRows.map((row) => ({
        target: {
          kind: 'comment' as const,
          parkingId: row.parkingId,
          commentId: row.id,
        },
        authorId: row.authorId,
        decision: ModerationDecisionMapper.toDomain(row),
      })),
      ...photoRows.map((row) => ({
        target: {
          kind: 'photo' as const,
          parkingId: row.parkingId,
          photoId: row.id,
        },
        authorId: row.addedById,
        decision: ModerationDecisionMapper.toDomain(row),
      })),
      ...parkingRows.map((row) => ({
        target: { kind: 'parking' as const, parkingId: row.id },
        authorId: row.addedById,
        decision: ModerationDecisionMapper.toDomain(row),
      })),
    ];
    return contents.sort(
      (a, b) =>
        (b.decision?.decidedAt.getTime() ?? 0) -
        (a.decision?.decidedAt.getTime() ?? 0),
    );
  }

  private restorePhoto(
    photoId: string,
    maxVisiblePhotos: number,
  ): Promise<UndoOutcome> {
    return this.drizzleService.db.transaction(async (tx) => {
      const [photo] = await tx
        .select({ parkingId: parkingPhotos.parkingId })
        .from(parkingPhotos)
        .where(eq(parkingPhotos.id, photoId))
        .limit(1);
      if (!photo) return 'not_moderated';

      // Lock the parking, like adding photos does: a restore and an addition cannot both take
      // the last free place.
      const { rows } = await tx.execute<{ count: number }>(sql`
        SELECT COALESCE(array_length(photos, 1), 0)::int AS count
        FROM parkings WHERE id = ${photo.parkingId} FOR UPDATE
      `);
      if ((rows[0]?.count ?? 0) >= maxVisiblePhotos) {
        // Only meaningful if the photo is still hidden (read after the lock).
        const [current] = await tx
          .select({ status: parkingPhotos.status })
          .from(parkingPhotos)
          .where(eq(parkingPhotos.id, photoId));
        return current?.status === 'hidden' ? 'no_room' : 'not_moderated';
      }

      const [restored] = await tx
        .update(parkingPhotos)
        .set(ModerationDecisionMapper.visible())
        .where(
          and(
            eq(parkingPhotos.id, photoId),
            eq(parkingPhotos.status, 'hidden'),
          ),
        )
        .returning({ url: parkingPhotos.url });
      if (!restored) return 'not_moderated';

      await tx
        .update(parkings)
        .set({
          photos: sql`COALESCE(${parkings.photos}, '{}'::text[]) || ARRAY[${restored.url}]::text[]`,
        })
        .where(eq(parkings.id, photo.parkingId));
      return 'undone';
    });
  }
}
