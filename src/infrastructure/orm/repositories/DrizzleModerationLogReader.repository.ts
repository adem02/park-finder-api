import { Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, or, sql, type SQL } from 'drizzle-orm';
import type {
  ModerationLogCursor,
  ModerationLogFilters,
  ModerationLogItem,
  ModerationLogReader,
} from '../../../application/gateway';
import type {
  ModerationAction,
  ModerationActorRole,
  ModerationLogScope,
  ModerationMetadata,
  ModerationTargetType,
} from '../../../domain/types/moderation.types';
import { DrizzleService } from '../drizzle/Drizzle.service';
import { moderationLog, parkings, users } from '../drizzle/schema';

const WORKFLOW_PREFIX = 'github:';

@Injectable()
export class DrizzleModerationLogReader implements ModerationLogReader {
  constructor(private readonly drizzleService: DrizzleService) {}

  async findPage(
    scope: ModerationLogScope,
    filters: ModerationLogFilters,
    cursor: ModerationLogCursor | null,
    limit: number,
  ): Promise<ModerationLogItem[]> {
    if (limit <= 0) return [];
    const { db } = this.drizzleService;

    const conditions: (SQL | undefined)[] = [
      scope.kind === 'own' ? eq(moderationLog.actor, scope.actorId) : undefined,
      filters.person
        ? or(
            eq(moderationLog.actor, filters.person),
            and(
              eq(moderationLog.targetType, 'user'),
              eq(moderationLog.targetId, filters.person),
            ),
          )
        : undefined,
      filters.action ? eq(moderationLog.action, filters.action) : undefined,
      // createdAt always comes from the app (a JS Date, millisecond precision), so the cursor's
      // Date compares exactly.
      cursor
        ? sql`(${moderationLog.createdAt}, ${moderationLog.id}) < (${cursor.createdAt.toISOString()}::timestamptz, ${cursor.id})`
        : undefined,
    ];
    const rows = await db
      .select()
      .from(moderationLog)
      .where(and(...conditions))
      .orderBy(desc(moderationLog.createdAt), desc(moderationLog.id))
      .limit(limit);
    if (rows.length === 0) return [];

    const metadataOf = (value: unknown): ModerationMetadata | null =>
      value && typeof value === 'object' ? (value as ModerationMetadata) : null;
    const parkingIdOf = (row: (typeof rows)[number]): string | null =>
      row.targetType === 'parking'
        ? row.targetId
        : (metadataOf(row.metadata)?.parkingId ?? null);

    // Names in two more queries (people, parkings), as in the overview: the log keeps no copy.
    const userIds = [
      ...new Set(
        rows.flatMap((row) => [
          ...(row.actor.startsWith(WORKFLOW_PREFIX) ? [] : [row.actor]),
          ...(row.targetType === 'user' ? [row.targetId] : []),
        ]),
      ),
    ];
    const parkingIds = [
      ...new Set(
        rows.map(parkingIdOf).filter((id): id is string => id !== null),
      ),
    ];
    const people: { id: string; username: string }[] =
      userIds.length > 0
        ? await db
            .select({ id: users.id, username: users.username })
            .from(users)
            .where(inArray(users.id, userIds))
        : [];
    const places: { id: string; name: string }[] =
      parkingIds.length > 0
        ? await db
            .select({ id: parkings.id, name: parkings.name })
            .from(parkings)
            .where(inArray(parkings.id, parkingIds))
        : [];
    const usernameOf = new Map(people.map((row) => [row.id, row.username]));
    const parkingNameOf = new Map(places.map((row) => [row.id, row.name]));

    return rows.map((row) => {
      const parkingId = parkingIdOf(row);
      return {
        id: row.id,
        // The columns are text; only the domain's values are ever written (see ModerationEntry).
        action: row.action as ModerationAction,
        actor: {
          id: row.actor,
          username: usernameOf.get(row.actor) ?? null,
          role: row.actorRole as ModerationActorRole,
        },
        target: {
          type: row.targetType as ModerationTargetType,
          id: row.targetId,
          username:
            row.targetType === 'user'
              ? (usernameOf.get(row.targetId) ?? null)
              : null,
          parkingId,
          parkingName: parkingId
            ? (parkingNameOf.get(parkingId) ?? null)
            : null,
        },
        reason: row.reason,
        metadata: metadataOf(row.metadata),
        createdAt: row.createdAt,
      };
    });
  }
}
