import { Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { UserRoleRepository } from '../../../application/gateway';
import { RoleVO } from '../../../domain/value-objects/Role.vo';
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
}
