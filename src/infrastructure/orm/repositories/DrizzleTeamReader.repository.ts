import { Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, ne, notLike, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type {
  TeamGrantor,
  TeamMemberItem,
  TeamReader,
  UserSearchItem,
} from '../../../application/gateway';
import {
  DELETED_USERNAME_PREFIX,
  SYSTEM_USER,
} from '../../../domain/constants/user.constants';
import { RoleVO } from '../../../domain/value-objects/Role.vo';
import type { TeamScope } from '../../../domain/types/team.types';
import { DrizzleService } from '../drizzle/Drizzle.service';
import { sanctions, userRoles, users } from '../drizzle/schema';

const WORKFLOW_PREFIX = 'github:';

/** LIKE treats % and _ as wildcards: a search for "a_b" means the characters, not a pattern. */
const escapeLike = (value: string) =>
  value.replace(/[\\%_]/g, (char) => `\\${char}`);

@Injectable()
export class DrizzleTeamReader implements TeamReader {
  constructor(private readonly drizzleService: DrizzleService) {}

  async listMembers(scope: TeamScope): Promise<TeamMemberItem[]> {
    if (scope.length === 0) return [];
    const grantor = alias(users, 'grantor');

    const rows = await this.drizzleService.db
      .select({
        userId: userRoles.userId,
        username: users.username,
        role: userRoles.role,
        grantedAt: userRoles.grantedAt,
        grantedBy: userRoles.grantedBy,
        grantorUsername: grantor.username,
      })
      .from(userRoles)
      .innerJoin(users, eq(users.id, userRoles.userId))
      .leftJoin(grantor, eq(grantor.id, userRoles.grantedBy))
      .where(inArray(userRoles.role, [...scope]))
      .orderBy(
        sql`array_position(ARRAY['super_admin','admin','moderator']::text[], ${userRoles.role}::text)`,
        asc(users.username),
      );

    return rows.map((row) => ({
      userId: row.userId,
      username: row.username,
      role: row.role,
      grantedAt: row.grantedAt,
      grantedBy: grantorOf(row.grantedBy, row.grantorUsername),
    }));
  }

  async searchUsers(prefix: string, limit: number): Promise<UserSearchItem[]> {
    if (limit <= 0) return [];
    const pattern = `${escapeLike(prefix.toLowerCase())}%`;

    const rows = await this.drizzleService.db
      .select({
        userId: users.id,
        username: users.username,
        role: userRoles.role,
        isMuted: sql<boolean>`EXISTS (
          SELECT 1 FROM ${sanctions}
          WHERE ${sanctions.userId} = ${users.id}
            AND ${sanctions.type} = 'mute'
            AND ${sanctions.liftedAt} IS NULL
            AND (${sanctions.endsAt} IS NULL OR ${sanctions.endsAt} > now())
        )`,
      })
      .from(users)
      .leftJoin(userRoles, eq(userRoles.userId, users.id))
      .where(
        and(
          sql`lower(${users.username}) LIKE ${pattern} ESCAPE '\\'`,
          ne(users.id, SYSTEM_USER.id),
          notLike(users.username, `${DELETED_USERNAME_PREFIX}%`),
        ),
      )
      .orderBy(asc(users.username))
      .limit(limit);

    return rows.map((row) => ({
      userId: row.userId,
      username: row.username,
      role: RoleVO.create(row.role ?? null).name,
      isMuted: row.isMuted,
    }));
  }
}

function grantorOf(grantedBy: string, username: string | null): TeamGrantor {
  return grantedBy.startsWith(WORKFLOW_PREFIX)
    ? { kind: 'workflow', login: grantedBy.slice(WORKFLOW_PREFIX.length) }
    : { kind: 'user', id: grantedBy, username };
}
