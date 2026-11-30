import { Injectable } from '@nestjs/common';
import { aliasedTable, and, desc, eq, isNull, sql } from 'drizzle-orm';
import type {
  SanctionHistoryItem,
  SanctionRepository,
} from '../../../application/gateway';
import { Sanction } from '../../../domain/entities/Sanction';
import { DrizzleService } from '../drizzle/Drizzle.service';
import { sanctions, users } from '../drizzle/schema';

type SanctionRow = typeof sanctions.$inferSelect;

const toDomain = (row: SanctionRow): Sanction =>
  Sanction.reconstitute({
    id: row.id,
    userId: row.userId,
    type: row.type,
    reason: row.reason,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    // Set null only if the issuing account row were deleted (accounts are anonymized instead).
    issuedBy: row.issuedById ?? '',
    issuedByRole: row.issuedByRole,
    liftedAt: row.liftedAt,
    liftedBy: row.liftedById,
    liftReason: row.liftReason,
  });

const issuers = aliasedTable(users, 'issuers');
const lifters = aliasedTable(users, 'lifters');

@Injectable()
export class DrizzleSanctionRepository implements SanctionRepository {
  constructor(private readonly drizzleService: DrizzleService) {}

  async lockPerson(userId: string): Promise<void> {
    await this.drizzleService.db.execute(
      sql`SELECT id FROM users WHERE id = ${userId} FOR NO KEY UPDATE`,
    );
  }

  async findNotLifted(userId: string): Promise<Sanction[]> {
    const rows = await this.drizzleService.db
      .select()
      .from(sanctions)
      .where(and(eq(sanctions.userId, userId), isNull(sanctions.liftedAt)))
      .orderBy(desc(sanctions.startsAt));
    return rows.map(toDomain);
  }

  async insert(sanction: Sanction): Promise<void> {
    await this.drizzleService.db.insert(sanctions).values({
      id: sanction.id,
      userId: sanction.userId,
      type: sanction.type,
      reason: sanction.reason,
      startsAt: sanction.startsAt,
      endsAt: sanction.endsAt,
      issuedById: sanction.issuedBy,
      issuedByRole: sanction.issuedByRole,
    });
  }

  async findById(id: string): Promise<Sanction | null> {
    const [row] = await this.drizzleService.db
      .select()
      .from(sanctions)
      .where(eq(sanctions.id, id))
      .limit(1);
    return row ? toDomain(row) : null;
  }

  async lift(
    id: string,
    liftedBy: string,
    reason: string | null,
    at: Date,
  ): Promise<boolean> {
    const lifted = await this.drizzleService.db
      .update(sanctions)
      .set({ liftedAt: at, liftedById: liftedBy, liftReason: reason })
      .where(and(eq(sanctions.id, id), isNull(sanctions.liftedAt)))
      .returning({ id: sanctions.id });
    return lifted.length > 0;
  }

  async findHistory(userId: string): Promise<SanctionHistoryItem[]> {
    const rows = await this.drizzleService.db
      .select({
        sanction: sanctions,
        issuerUsername: issuers.username,
        lifterUsername: lifters.username,
      })
      .from(sanctions)
      .leftJoin(issuers, eq(issuers.id, sanctions.issuedById))
      .leftJoin(lifters, eq(lifters.id, sanctions.liftedById))
      .where(eq(sanctions.userId, userId))
      .orderBy(desc(sanctions.startsAt), desc(sanctions.id));
    return rows.map((row) => ({
      sanction: toDomain(row.sanction),
      issuerUsername: row.issuerUsername,
      lifterUsername: row.lifterUsername,
    }));
  }
}
