import { Injectable } from '@nestjs/common';
import { and, desc, eq, lt, or, type SQL } from 'drizzle-orm';
import { CommentCursor, CommentRepository } from '../../../application/gateway';
import { Comment } from '../../../domain/entities/Comment';
import type { ContentViewer } from '../../../domain/types/content-moderation.types';
import { DrizzleService } from '../drizzle/Drizzle.service';
import { comments, users } from '../drizzle/schema';
import { CommentMapper } from '../mapper/Comment.mapper';

/** Hidden comments: only for their author and for the team (docs/moderation-domain.md, section 3). */
const visibleTo = (viewer: ContentViewer): SQL | undefined => {
  if (viewer.seesHidden) return undefined;
  const visible = eq(comments.status, 'visible');
  return viewer.userId
    ? or(visible, eq(comments.authorId, viewer.userId))
    : visible;
};

@Injectable()
export class DrizzleCommentRepository implements CommentRepository {
  constructor(private readonly drizzleService: DrizzleService) {}

  async findById(id: string): Promise<Comment | null> {
    const [row] = await this.drizzleService.db
      .select({ comment: comments, author: users })
      .from(comments)
      .innerJoin(users, eq(comments.authorId, users.id))
      .where(eq(comments.id, id))
      .limit(1);

    return row
      ? CommentMapper.toDomain({ ...row.comment, author: row.author })
      : null;
  }

  async findRecentByParkingId(
    parkingId: string,
    limit: number,
    viewer: ContentViewer,
  ): Promise<Comment[]> {
    const rows = await this.drizzleService.db
      .select({ comment: comments, author: users })
      .from(comments)
      .innerJoin(users, eq(comments.authorId, users.id))
      .where(and(eq(comments.parkingId, parkingId), visibleTo(viewer)))
      .orderBy(desc(comments.createdAt), desc(comments.id))
      .limit(limit);

    return rows.map((row) =>
      CommentMapper.toDomain({ ...row.comment, author: row.author }),
    );
  }

  async findPageByParkingId(
    parkingId: string,
    cursor: CommentCursor | null,
    limit: number,
    viewer: ContentViewer,
  ): Promise<Comment[]> {
    const rows = await this.drizzleService.db
      .select({ comment: comments, author: users })
      .from(comments)
      .innerJoin(users, eq(comments.authorId, users.id))
      .where(
        and(
          eq(comments.parkingId, parkingId),
          visibleTo(viewer),
          cursor
            ? or(
                lt(comments.createdAt, cursor.createdAt),
                and(
                  eq(comments.createdAt, cursor.createdAt),
                  lt(comments.id, cursor.id),
                ),
              )
            : undefined,
        ),
      )
      .orderBy(desc(comments.createdAt), desc(comments.id))
      .limit(limit);

    return rows.map((row) =>
      CommentMapper.toDomain({ ...row.comment, author: row.author }),
    );
  }

  async create(comment: Comment): Promise<void> {
    await this.drizzleService.db.insert(comments).values({
      id: comment.id,
      content: comment.content,
      parkingId: comment.parking.id,
      authorId: comment.author.id,
      createdAt: comment.createdAt,
    });
  }
}
