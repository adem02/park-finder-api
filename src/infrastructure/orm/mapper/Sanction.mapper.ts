import { Sanction } from '../../../domain/entities/Sanction';
import { sanctions } from '../drizzle/schema';

type SanctionRow = typeof sanctions.$inferSelect;

export class SanctionMapper {
  static toDomain(row: SanctionRow): Sanction {
    return Sanction.reconstitute({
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
  }
}
