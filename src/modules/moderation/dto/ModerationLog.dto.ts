import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import type {
  ModerationLogCursor,
  ModerationLogItem,
} from '../../../application/gateway';
import type { ListModerationLogResponse } from '../../../application/moderation/ListModerationLog.use-case';
import {
  MODERATION_ACTIONS,
  MODERATION_LOG_DEFAULT_LIMIT,
  MODERATION_LOG_MAX_LIMIT,
  MODERATION_TARGET_TYPES,
} from '../../../domain/constants/moderation.constants';
import type { ModerationAction } from '../../../domain/types/moderation.types';

/** Opaque to the client: base64url of the keyset position. */
export function encodeModerationLogCursor(cursor: ModerationLogCursor): string {
  return Buffer.from(
    JSON.stringify([cursor.createdAt.toISOString(), cursor.id]),
    'utf-8',
  ).toString('base64url');
}

export function decodeModerationLogCursor(
  token: string,
): ModerationLogCursor | null {
  try {
    const parsed: unknown = JSON.parse(
      Buffer.from(token, 'base64url').toString('utf-8'),
    );
    if (!Array.isArray(parsed) || parsed.length !== 2) return null;
    const [iso, id] = parsed as unknown[];
    const createdAt = new Date(typeof iso === 'string' ? iso : '');
    if (Number.isNaN(createdAt.getTime()) || typeof id !== 'string') {
      return null;
    }
    return { createdAt, id };
  } catch {
    return null;
  }
}

export class ModerationLogQueryDTO {
  @ApiProperty({
    required: false,
    description: 'nextCursor of the previous page',
  })
  @IsOptional()
  @IsString()
  cursor?: string;

  @ApiProperty({
    required: false,
    default: MODERATION_LOG_DEFAULT_LIMIT,
    maximum: MODERATION_LOG_MAX_LIMIT,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MODERATION_LOG_MAX_LIMIT)
  limit?: number;

  @ApiProperty({
    required: false,
    description: 'A user id: entries where this person acted or was the target',
  })
  @IsOptional()
  @IsString()
  person?: string;

  @ApiProperty({ required: false, enum: MODERATION_ACTIONS })
  @IsOptional()
  @IsIn(MODERATION_ACTIONS)
  action?: ModerationAction;
}

class LogActorDTO {
  @ApiProperty({ description: 'A user id, or github:<login> for the workflow' })
  readonly id!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Pseudonym, never the email; null for the workflow',
  })
  readonly username!: string | null;

  @ApiProperty({
    enum: ['moderator', 'admin', 'super_admin', 'workflow'],
    description: 'Role at the time of the action',
  })
  readonly role!: string;
}

class LogTargetDTO {
  @ApiProperty({ enum: MODERATION_TARGET_TYPES })
  readonly type!: string;

  @ApiProperty()
  readonly id!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Pseudonym when the target is a person',
  })
  readonly username!: string | null;

  @ApiProperty({ type: String, nullable: true })
  readonly parkingId!: string | null;

  @ApiProperty({ type: String, nullable: true })
  readonly parkingName!: string | null;
}

export class ModerationLogEntryDTO {
  @ApiProperty() readonly id: string;
  @ApiProperty({ enum: MODERATION_ACTIONS }) readonly action: string;
  @ApiProperty({ type: LogActorDTO }) readonly actor: LogActorDTO;
  @ApiProperty({
    type: LogTargetDTO,
    description: 'Never the text of a content (the log keeps none)',
  })
  readonly target: LogTargetDTO;
  @ApiProperty({ type: String, nullable: true }) readonly reason: string | null;
  @ApiProperty({
    type: Object,
    nullable: true,
    description:
      'Ids and short values: reasonCode, closedReports, count, endsAt, sanctionId…',
  })
  readonly metadata: Record<string, string> | null;
  @ApiProperty() readonly createdAt: Date;

  constructor(item: ModerationLogItem) {
    this.id = item.id;
    this.action = item.action;
    this.actor = { ...item.actor };
    this.target = { ...item.target };
    this.reason = item.reason;
    this.metadata = item.metadata ? { ...item.metadata } : null;
    this.createdAt = item.createdAt;
  }
}

export class ModerationLogOutputDTO {
  @ApiProperty({ type: [ModerationLogEntryDTO] })
  readonly items: ModerationLogEntryDTO[];

  @ApiProperty({ type: String, nullable: true })
  readonly nextCursor: string | null;

  constructor({ items, nextCursor }: ListModerationLogResponse) {
    this.items = items.map((item) => new ModerationLogEntryDTO(item));
    this.nextCursor = nextCursor ? encodeModerationLogCursor(nextCursor) : null;
  }
}
