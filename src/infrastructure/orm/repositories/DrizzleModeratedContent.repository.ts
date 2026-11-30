import { Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import type {
  ModeratedContent,
  ModeratedContentRepository,
  RestoreOutcome,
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
    if (target.kind === 'comment') {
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

    const [row] = await db
      .select()
      .from(parkingPhotos)
      .where(eq(parkingPhotos.id, target.photoId))
      .limit(1);
    return row
      ? {
          target: { kind: 'photo', parkingId: row.parkingId, photoId: row.id },
          authorId: row.addedById,
          decision: ModerationDecisionMapper.toDomain(row),
        }
      : null;
  }

  async hide(
    target: ModeratableTarget,
    decision: ModerationDecisionVO,
  ): Promise<boolean> {
    const columns = ModerationDecisionMapper.hiddenBy(decision);

    if (target.kind === 'comment') {
      const hidden = await this.drizzleService.db
        .update(comments)
        .set(columns)
        .where(
          and(
            eq(comments.id, target.commentId),
            eq(comments.status, 'visible'),
          ),
        )
        .returning({ id: comments.id });
      return hidden.length > 0;
    }

    // decisions.md A6: the photo leaves the parking's display list, so every reader of that list
    // stays right without knowing about moderation.
    return this.drizzleService.db.transaction(async (tx) => {
      const [photo] = await tx
        .update(parkingPhotos)
        .set(columns)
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
        .set({ photos: sql`array_remove(${parkings.photos}, ${photo.url})` })
        .where(eq(parkings.id, photo.parkingId));
      return true;
    });
  }

  async restore(
    target: ModeratableTarget,
    maxVisiblePhotos: number,
  ): Promise<RestoreOutcome> {
    if (target.kind === 'comment') {
      const restored = await this.drizzleService.db
        .update(comments)
        .set(ModerationDecisionMapper.visible())
        .where(
          and(eq(comments.id, target.commentId), eq(comments.status, 'hidden')),
        )
        .returning({ id: comments.id });
      return restored.length > 0 ? 'restored' : 'not_hidden';
    }

    return this.drizzleService.db.transaction(async (tx) => {
      const [photo] = await tx
        .select({
          parkingId: parkingPhotos.parkingId,
          url: parkingPhotos.url,
          status: parkingPhotos.status,
        })
        .from(parkingPhotos)
        .where(eq(parkingPhotos.id, target.photoId))
        .limit(1);
      if (!photo) return 'not_hidden';

      // Lock the parking, like adding photos does: a restore and an addition cannot both take
      // the last free place.
      const { rows } = await tx.execute<{ count: number }>(sql`
        SELECT COALESCE(array_length(photos, 1), 0)::int AS count
        FROM parkings WHERE id = ${photo.parkingId} FOR UPDATE
      `);
      if ((rows[0]?.count ?? 0) >= maxVisiblePhotos) {
        // Checked after the lock, but only meaningful if the photo is still hidden.
        const [current] = await tx
          .select({ status: parkingPhotos.status })
          .from(parkingPhotos)
          .where(eq(parkingPhotos.id, target.photoId));
        return current?.status === 'hidden' ? 'no_room' : 'not_hidden';
      }

      const [restored] = await tx
        .update(parkingPhotos)
        .set(ModerationDecisionMapper.visible())
        .where(
          and(
            eq(parkingPhotos.id, target.photoId),
            eq(parkingPhotos.status, 'hidden'),
          ),
        )
        .returning({ url: parkingPhotos.url });
      if (!restored) return 'not_hidden';

      await tx
        .update(parkings)
        .set({
          photos: sql`COALESCE(${parkings.photos}, '{}'::text[]) || ARRAY[${restored.url}]::text[]`,
        })
        .where(eq(parkings.id, photo.parkingId));
      return 'restored';
    });
  }
}
