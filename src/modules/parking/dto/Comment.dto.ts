import { ApiProperty } from '@nestjs/swagger';
import { Comment } from '../../../domain/entities/Comment';

class CommentAuthorDto {
  @ApiProperty({ example: 'a1b2c3d4-...' })
  id: string;

  @ApiProperty({ example: 'johndoe' })
  username: string;

  @ApiProperty({
    example: 'https://cdn.example.com/photo.jpg',
    required: false,
  })
  photoUrl?: string;
}

class ContentModerationDto {
  @ApiProperty({
    enum: ['inappropriate', 'personal_data', 'spam', 'other'],
    description: 'Why the team hid it',
  })
  reason!: string;

  @ApiProperty({ type: String, nullable: true })
  note!: string | null;
}

export class CommentResponseDto {
  @ApiProperty({ example: 'a1b2c3d4-...' })
  readonly id: string;

  @ApiProperty({ example: 'Très bon parking, sûr et bien éclairé.' })
  readonly content: string;

  @ApiProperty({ type: CommentAuthorDto })
  readonly author: CommentAuthorDto;

  @ApiProperty()
  readonly createdAt: Date;

  @ApiProperty({ required: false })
  readonly updatedAt?: Date;

  @ApiProperty({
    type: ContentModerationDto,
    nullable: true,
    description:
      'Hidden by the team (only its author and the team receive it). Null when visible.',
  })
  readonly moderation: ContentModerationDto | null;

  constructor(comment: Comment) {
    const { author } = comment;
    this.id = comment.id;
    this.content = comment.content;
    this.author = {
      id: author.id,
      username: author.username,
      photoUrl: author.photoUrl,
    };
    this.createdAt = comment.createdAt;
    this.updatedAt = comment.updatedAt;
    this.moderation = comment.moderation
      ? { reason: comment.moderation.reason, note: comment.moderation.note }
      : null;
  }
}
