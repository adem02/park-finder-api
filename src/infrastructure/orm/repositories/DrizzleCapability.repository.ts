import { Injectable } from '@nestjs/common';
import { and, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm';
import type { CapabilityRepository } from '../../../application/gateway';
import type {
  Capability,
  CapabilityGrant,
} from '../../../domain/types/role.types';
import { DrizzleService } from '../drizzle/Drizzle.service';
import { adminCapabilities, userRoles } from '../drizzle/schema';

@Injectable()
export class DrizzleCapabilityRepository implements CapabilityRepository {
  constructor(private readonly drizzleService: DrizzleService) {}

  async findInForce(userId: string, now: Date): Promise<CapabilityGrant[]> {
    return (await this.findInForceFor([userId], now)).get(userId) ?? [];
  }

  async findInForceFor(
    userIds: readonly string[],
    now: Date,
  ): Promise<Map<string, CapabilityGrant[]>> {
    const byUser = new Map<string, CapabilityGrant[]>();
    if (userIds.length === 0) return byUser;

    const rows = await this.drizzleService.db
      .select({
        userId: adminCapabilities.userId,
        capability: adminCapabilities.capability,
        expiresAt: adminCapabilities.expiresAt,
      })
      .from(adminCapabilities)
      .where(
        and(
          inArray(adminCapabilities.userId, [...userIds]),
          or(
            isNull(adminCapabilities.expiresAt),
            gt(adminCapabilities.expiresAt, now),
          ),
        ),
      )
      .orderBy(adminCapabilities.capability);

    for (const row of rows) {
      const grants = byUser.get(row.userId) ?? [];
      grants.push({ capability: row.capability, expiresAt: row.expiresAt });
      byUser.set(row.userId, grants);
    }
    return byUser;
  }

  async grant(
    userId: string,
    { capability, expiresAt }: CapabilityGrant,
    grantedBy: string,
  ): Promise<'written' | 'unchanged' | 'not_admin'> {
    // Inserted only while the person is an admin: the role check and the write are one statement.
    // A concurrent removal either waits on the foreign key, then cascades this row away, or makes
    // the SELECT find nothing.
    const expires = expiresAt ? expiresAt.toISOString() : null;
    const result = await this.drizzleService.db.execute<{ userId: string }>(sql`
      INSERT INTO ${adminCapabilities} ("userId", "capability", "grantedBy", "expiresAt")
      SELECT "userId", ${capability}::"Capability", ${grantedBy}, ${expires}::timestamptz
      FROM ${userRoles} WHERE "userId" = ${userId} AND "role" = 'admin'
      ON CONFLICT ("userId", "capability") DO UPDATE
        SET "expiresAt" = EXCLUDED."expiresAt",
            "grantedBy" = EXCLUDED."grantedBy",
            "grantedAt" = now()
        WHERE ${adminCapabilities}."expiresAt" IS DISTINCT FROM EXCLUDED."expiresAt"
      RETURNING "userId"
    `);
    if (result.rows.length > 0) return 'written';

    const [admin] = await this.drizzleService.db
      .select({ userId: userRoles.userId })
      .from(userRoles)
      .where(and(eq(userRoles.userId, userId), eq(userRoles.role, 'admin')))
      .limit(1);
    return admin ? 'unchanged' : 'not_admin';
  }

  async revoke(userId: string, capability: Capability): Promise<boolean> {
    const deleted = await this.drizzleService.db
      .delete(adminCapabilities)
      .where(
        and(
          eq(adminCapabilities.userId, userId),
          eq(adminCapabilities.capability, capability),
        ),
      )
      .returning({ userId: adminCapabilities.userId });

    return deleted.length > 0;
  }
}
