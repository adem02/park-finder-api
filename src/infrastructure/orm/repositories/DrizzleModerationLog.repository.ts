import { Injectable } from '@nestjs/common';
import { ModerationLog } from '../../../application/gateway';
import { ModerationEntry } from '../../../domain/entities/ModerationEntry';
import { DrizzleService } from '../drizzle/Drizzle.service';
import { moderationLog } from '../drizzle/schema';

@Injectable()
export class DrizzleModerationLog implements ModerationLog {
  constructor(private readonly drizzleService: DrizzleService) {}

  async append(entry: ModerationEntry): Promise<void> {
    await this.drizzleService.db.insert(moderationLog).values({
      id: entry.id,
      actor: entry.actor,
      actorRole: entry.actorRole,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId,
      reason: entry.reason,
      metadata: entry.metadata,
      createdAt: entry.createdAt,
    });
  }
}
