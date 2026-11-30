import { Injectable } from '@nestjs/common';
import { and, eq, or, sql, type SQL } from 'drizzle-orm';
import { ParkingPhotoRepository } from '../../../application/gateway/ParkingPhoto.repository';
import type {
  ParkingPhotoRecord,
  ParkingPhotoView,
} from '../../../domain/types/parking-photo.types';
import type { ContentViewer } from '../../../domain/types/content-moderation.types';
import { ModerationDecisionMapper } from '../mapper/ModerationDecision.mapper';
import { DrizzleService } from '../drizzle/Drizzle.service';
import { parkingPhotos, parkings } from '../drizzle/schema';

/**
 * The photo ledger and the parking's display list (`parkings.photos`) change together, in one
 * transaction: readers keep using the list, the ledger knows who posted what.
 */
type PhotoRow = typeof parkingPhotos.$inferSelect;

const toView = (row: PhotoRow): ParkingPhotoView => ({
  id: row.id,
  parkingId: row.parkingId,
  url: row.url,
  addedById: row.addedById,
  awardedPoints: row.awardedPoints,
  createdAt: row.createdAt,
  moderation: ModerationDecisionMapper.toDomain(row),
});

/** Hidden photos: only for their author and for the team (docs/moderation-domain.md, section 3). */
const visibleTo = (viewer: ContentViewer): SQL | undefined => {
  if (viewer.seesHidden) return undefined;
  const visible = eq(parkingPhotos.status, 'visible');
  return viewer.userId
    ? or(visible, eq(parkingPhotos.addedById, viewer.userId))
    : visible;
};

@Injectable()
export class DrizzleParkingPhotoRepository implements ParkingPhotoRepository {
  constructor(private readonly drizzleService: DrizzleService) {}

  async findByParkingId(
    parkingId: string,
    viewer: ContentViewer,
  ): Promise<ParkingPhotoView[]> {
    const rows = await this.drizzleService.db
      .select({ photo: parkingPhotos })
      .from(parkingPhotos)
      .innerJoin(parkings, eq(parkings.id, parkingPhotos.parkingId))
      .where(and(eq(parkingPhotos.parkingId, parkingId), visibleTo(viewer)))
      // A hidden photo is out of the display list (array_position is null): it comes last.
      .orderBy(
        sql`array_position(${parkings.photos}, ${parkingPhotos.url}) NULLS LAST`,
        parkingPhotos.createdAt,
      );
    return rows.map((row) => toView(row.photo));
  }

  async findById(id: string): Promise<ParkingPhotoView | null> {
    const [row] = await this.drizzleService.db
      .select()
      .from(parkingPhotos)
      .where(eq(parkingPhotos.id, id))
      .limit(1);
    return row ? toView(row) : null;
  }

  async add(
    parkingId: string,
    photos: ReadonlyArray<ParkingPhotoRecord>,
    maxPhotos: number,
  ): Promise<boolean> {
    if (photos.length === 0) return true;

    return this.drizzleService.db.transaction(async (tx) => {
      // Lock the parking: two people adding at once cannot go over the limit.
      const { rows } = await tx.execute<{ count: number }>(sql`
        SELECT COALESCE(array_length(photos, 1), 0)::int AS count
        FROM parkings WHERE id = ${parkingId} FOR UPDATE
      `);
      const current = rows[0];
      if (!current || current.count + photos.length > maxPhotos) return false;

      await tx.insert(parkingPhotos).values([...photos]);
      const urls = sql.join(
        photos.map((photo) => sql`${photo.url}`),
        sql`, `,
      );
      await tx
        .update(parkings)
        .set({
          photos: sql`COALESCE(${parkings.photos}, '{}'::text[]) || ARRAY[${urls}]::text[]`,
        })
        .where(eq(parkings.id, parkingId));
      return true;
    });
  }

  async remove(photo: ParkingPhotoRecord): Promise<void> {
    await this.drizzleService.db.transaction(async (tx) => {
      await tx.delete(parkingPhotos).where(eq(parkingPhotos.id, photo.id));
      await tx
        .update(parkings)
        .set({ photos: sql`array_remove(${parkings.photos}, ${photo.url})` })
        .where(eq(parkings.id, photo.parkingId));
    });
  }
}
