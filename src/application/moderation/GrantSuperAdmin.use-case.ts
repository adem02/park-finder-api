import { Inject, Injectable } from '@nestjs/common';
import {
  MODERATION_LOG,
  TRANSACTION_RUNNER,
  USER_REPOSITORY,
  USER_ROLE_REPOSITORY,
} from '../../common/constants/injection-tokens.constants';
import type {
  ModerationLog,
  TransactionRunner,
  UserRepository,
  UserRoleRepository,
} from '../gateway';
import { ModerationEntry } from '../../domain/entities/ModerationEntry';
import { ResourceNotFoundException } from '../../domain/exceptions/ResourceNotFound.exception';
import { WorkflowOperatorVO } from '../../domain/value-objects/WorkflowOperator.vo';
import { UuidGenerator } from '../../common/utils/UuidGenerator';

export interface GrantSuperAdminRequest {
  operator: WorkflowOperatorVO;
  targetUserId: string;
}

export type GrantSuperAdminOutcome = 'granted' | 'already_super_admin';

/**
 * Only called by the GitHub workflow (never by an API route): makes a user super-admin, replacing
 * a lower role, and logs it with the previous role, in one transaction. Re-runnable.
 */
@Injectable()
export class GrantSuperAdminUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(USER_ROLE_REPOSITORY) private readonly roles: UserRoleRepository,
    @Inject(MODERATION_LOG) private readonly log: ModerationLog,
    @Inject(TRANSACTION_RUNNER) private readonly transaction: TransactionRunner,
  ) {}

  async execute({
    operator,
    targetUserId,
  }: GrantSuperAdminRequest): Promise<GrantSuperAdminOutcome> {
    const target = await this.users.findById(targetUserId);
    if (!target || target.isDeleted() || target.isSystem()) {
      throw new ResourceNotFoundException(`User ${targetUserId} not found`);
    }

    const previousRole = await this.roles.findRoleOf(targetUserId);
    if (previousRole.name === 'super_admin') return 'already_super_admin';

    return this.transaction.run(async () => {
      const changed = await this.roles.grantReplacing(
        targetUserId,
        'super_admin',
        operator.actor,
      );
      if (!changed) return 'already_super_admin';

      await this.log.append(
        ModerationEntry.superAdminGranted({
          id: UuidGenerator.Generate(),
          operator,
          targetUserId,
          previousRole: previousRole.name,
          at: new Date(),
        }),
      );
      return 'granted';
    });
  }
}
