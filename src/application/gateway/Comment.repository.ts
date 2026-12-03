import { Comment } from '../../domain/entities/Comment';
import type { ContentViewer } from '../../domain/types/content-moderation.types';

export interface CommentCursor {
  createdAt: Date;
  id: string;
}

export interface CommentRepository {
  /** With its author, hidden or not; the parking is only known by its id. */
  findById(id: string): Promise<Comment | null>;
  /** Hidden comments only for their author and for a viewer who sees hidden content (team). */
  findRecentByParkingId(
    parkingId: string,
    limit: number,
    viewer: ContentViewer,
  ): Promise<Comment[]>;
  findPageByParkingId(
    parkingId: string,
    cursor: CommentCursor | null,
    limit: number,
    viewer: ContentViewer,
  ): Promise<Comment[]>;
  create(comment: Comment): Promise<void>;
}
