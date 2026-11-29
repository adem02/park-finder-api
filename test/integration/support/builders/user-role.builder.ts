import { eq } from 'drizzle-orm';
import { DrizzleService } from '../../../../src/infrastructure/orm/drizzle/Drizzle.service';
import { userRoles } from '../../../../src/infrastructure/orm/drizzle/schema';
import type { StoredRole } from '../../../../src/domain/types/role.types';
import { UserBuilder } from './user.builder';

export interface UserRoleRow {
  userId: string;
  role: StoredRole;
  grantedBy: string;
  grantedAt: Date;
}

/**
 * Builder for the `user_roles` table. Defaults to a moderator; a super-admin is granted by
 * `github:test`, as the database requires. Creates a user when none is given.
 */
export class UserRoleBuilder {
  private userId?: string;
  private role: StoredRole = 'moderator';
  private grantedBy?: string;

  constructor(private readonly drizzleService: DrizzleService) {}

  forUser(userId: string): this {
    this.userId = userId;
    return this;
  }

  withRole(role: StoredRole): this {
    this.role = role;
    return this;
  }

  grantedByWhom(grantedBy: string): this {
    this.grantedBy = grantedBy;
    return this;
  }

  async create(): Promise<UserRoleRow> {
    const userId =
      this.userId ?? (await new UserBuilder(this.drizzleService).create()).id;
    const row: UserRoleRow = {
      userId,
      role: this.role,
      grantedBy:
        this.grantedBy ??
        (this.role === 'super_admin' ? 'github:test' : 'test-setup'),
      grantedAt: new Date(),
    };
    await this.drizzleService.db.insert(userRoles).values(row);
    return row;
  }

  /** Removes a role, like a demotion would. */
  static async remove(
    drizzleService: DrizzleService,
    userId: string,
  ): Promise<void> {
    await drizzleService.db
      .delete(userRoles)
      .where(eq(userRoles.userId, userId));
  }
}
