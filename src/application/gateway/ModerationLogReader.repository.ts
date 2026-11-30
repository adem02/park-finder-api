import type {
  ModerationAction,
  ModerationActorRole,
  ModerationLogScope,
  ModerationMetadata,
  ModerationTargetType,
} from '../../domain/types/moderation.types';

/** Narrow the log: entries involving a person (as actor or as target), entries of one action. */
export interface ModerationLogFilters {
  person: string | null;
  action: ModerationAction | null;
}

/** Keyset position: newest first, the id breaks ties. */
export interface ModerationLogCursor {
  createdAt: Date;
  id: string;
}

/**
 * One log entry as the team reads it (read model): names resolved for people and parkings, never
 * the text of a content (the log keeps none, threat T3).
 */
export interface ModerationLogItem {
  id: string;
  action: ModerationAction;
  /** `id` is a user id, or `github:<login>` for the workflow (then `username` is null). */
  actor: { id: string; username: string | null; role: ModerationActorRole };
  target: {
    type: ModerationTargetType;
    id: string;
    /** The person's pseudonym when the target is a person. */
    username: string | null;
    /** The parking concerned, for a parking, a comment or a photo. */
    parkingId: string | null;
    parkingName: string | null;
  };
  reason: string | null;
  metadata: ModerationMetadata | null;
  createdAt: Date;
}

/**
 * Reading the audit log, kept apart from ModerationLog (append only): the team reads, nobody
 * changes an entry.
 */
export interface ModerationLogReader {
  findPage(
    scope: ModerationLogScope,
    filters: ModerationLogFilters,
    cursor: ModerationLogCursor | null,
    limit: number,
  ): Promise<ModerationLogItem[]>;
}
