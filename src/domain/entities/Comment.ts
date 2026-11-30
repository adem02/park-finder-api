import { Parking } from './Parking';
import { User } from './User';
import { InvalidCommentContentLengthException } from '../exceptions/InvalidCommentContentLength.exception';
import { ModerationDecisionVO } from '../value-objects/ModerationDecision.vo';

interface CommentParams {
  id: string;
  content: string;
  parking: Parking;
  author: User;
  createdAt: Date;
  updatedAt?: Date;
  /** The decision that hid it; absent when visible. */
  moderation?: ModerationDecisionVO | null;
}

export class Comment {
  private constructor(
    readonly id: string,
    readonly content: string,
    readonly parking: Parking,
    readonly author: User,
    readonly createdAt: Date,
    readonly updatedAt?: Date,
    readonly moderation: ModerationDecisionVO | null = null,
  ) {}

  /** Hidden by the team: shown only to its author (with the reason) and to the team. */
  isHidden(): boolean {
    return this.moderation !== null;
  }

  static create(params: CommentParams) {
    if (params.content.length < 1 || params.content.length > 500) {
      throw new InvalidCommentContentLengthException(
        'Comment content length must be between 1 to 500 characters long.',
      );
    }

    return new Comment(
      params.id,
      params.content,
      params.parking,
      params.author,
      params.createdAt,
      params.updatedAt,
      params.moderation ?? null,
    );
  }

  edit(newContent: string): Comment {
    if (newContent.length < 1 || newContent.length > 500) {
      throw new InvalidCommentContentLengthException(
        'Comment content length must be between 1 to 500 characters long.',
      );
    }

    return new Comment(
      this.id,
      newContent,
      this.parking,
      this.author,
      this.createdAt,
      new Date(),
      this.moderation,
    );
  }
}
