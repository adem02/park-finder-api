import type {
  ParkingPhotoRecord,
  ParkingPhotoView,
} from '../../domain/types/parking-photo.types';
import type { ContentViewer } from '../../domain/types/content-moderation.types';

export interface ParkingPhotoRepository {
  /**
   * In display order (the parking's photo list, hidden ones last). Hidden photos only for their
   * author and for a viewer who sees hidden content (team).
   */
  findByParkingId(
    parkingId: string,
    viewer: ContentViewer,
  ): Promise<ParkingPhotoView[]>;
  /** Hidden or not. */
  findById(id: string): Promise<ParkingPhotoView | null>;
  /**
   * Appends photos to the parking, atomically: the parking row is locked, and nothing is added
   * (returns false) if that would go over `maxPhotos`.
   */
  add(
    parkingId: string,
    photos: ReadonlyArray<ParkingPhotoRecord>,
    maxPhotos: number,
  ): Promise<boolean>;
  /** Removes the photo from the ledger and from the parking's photo list. */
  remove(photo: ParkingPhotoRecord): Promise<void>;
}
