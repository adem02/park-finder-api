import { Injectable } from '@nestjs/common';
import { and, count, eq, ne, sql } from 'drizzle-orm';
import { UserRoleRepository } from '../../../application/gateway';
import { RoleVO } from '../../../domain/value-objects/Role.vo';
import type { StoredRole } from '../../../domain/types/role.types';
import { DrizzleService } from '../drizzle/Drizzle.service';
import { userRoles } from '../drizzle/schema';

@Injectable()
export class DrizzleUserRoleRepository implements UserRoleRepository {
  constructor(private readonly drizzleService: DrizzleService) {}

  async findRoleOf(userId: string): Promise<RoleVO> {
    const [row] = await this.drizzleService.db
      .select({ role: userRoles.role })
      .from(userRoles)
      .where(eq(userRoles.userId, userId))
      .limit(1);

    return RoleVO.create(row?.role ?? null);
  }

  async grant(
    userId: string,
    role: StoredRole,
    grantedBy: string,
  ): Promise<boolean> {
    // One role per user (primary key): of two concurrent grants, only one inserts.
    const inserted = await this.drizzleService.db
      .insert(userRoles)
      .values({ userId, role, grantedBy })
      .onConflictDoNothing({ target: userRoles.userId })
      .returning({ userId: userRoles.userId });

    return inserted.length > 0;
  }

  async grantReplacing(
    userId: string,
    role: StoredRole,
    grantedBy: string,
  ): Promise<boolean> {
    const written = await this.drizzleService.db
      .insert(userRoles)
      .values({ userId, role, grantedBy })
      .onConflictDoUpdate({
        target: userRoles.userId,
        set: { role, grantedBy, grantedAt: sql`now()` },
        setWhere: ne(userRoles.role, role),
      })
      .returning({ userId: userRoles.userId });

    return written.length > 0;
  }

  async replace(
    userId: string,
    from: StoredRole,
    to: StoredRole,
    grantedBy: string,
  ): Promise<boolean> {
    const updated = await this.drizzleService.db
      .update(userRoles)
      .set({ role: to, grantedBy, grantedAt: sql`now()` })
      .where(and(eq(userRoles.userId, userId), eq(userRoles.role, from)))
      .returning({ userId: userRoles.userId });

    return updated.length > 0;
  }

  async countWithRole(role: StoredRole): Promise<number> {
    const [row] = await this.drizzleService.db
      .select({ total: count() })
      .from(userRoles)
      .where(eq(userRoles.role, role));

    return row?.total ?? 0;
  }

  async revoke(userId: string, role: StoredRole): Promise<boolean> {
    const deleted = await this.drizzleService.db
      .delete(userRoles)
      .where(and(eq(userRoles.userId, userId), eq(userRoles.role, role)))
      .returning({ userId: userRoles.userId });

    return deleted.length > 0;
  }
}
