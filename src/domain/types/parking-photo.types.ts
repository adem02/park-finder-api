import type { ModerationDecisionVO } from '../value-objects/ModerationDecision.vo';

/** One photo of a parking, with who posted it (parking_photos ledger). */
export interface ParkingPhotoRecord {
  id: string;
  parkingId: string;
  url: string;
  addedById: string;
  /** Points given for this photo (0 when posted with the parking), taken back on removal. */
  awardedPoints: number;
  createdAt: Date;
}

/** A photo as read back: the ledger row and the decision hiding it (null while visible). */
export interface ParkingPhotoView extends ParkingPhotoRecord {
  moderation: ModerationDecisionVO | null;
}
