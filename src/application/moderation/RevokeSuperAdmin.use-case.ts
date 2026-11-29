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
import { LastSuperAdminException } from '../../domain/exceptions/LastSuperAdmin.exception';
import { ResourceNotFoundException } from '../../domain/exceptions/ResourceNotFound.exception';
import { WorkflowOperatorVO } from '../../domain/value-objects/WorkflowOperator.vo';
import { UuidGenerator } from '../../common/utils/UuidGenerator';

export interface RevokeSuperAdminRequest {
  operator: WorkflowOperatorVO;
  targetUserId: string;
}

export type RevokeSuperAdminOutcome = 'revoked' | 'not_super_admin';

/**
 * Only called by the GitHub workflow: takes super-admin back (the user becomes a plain user) and
 * logs it, in one transaction. Never leaves the app without a super-admin. Re-runnable.
 * Runs are serialized by the workflow's concurrency group, so the last-one check cannot race.
 */
@Injectable()
export class RevokeSuperAdminUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(USER_ROLE_REPOSITORY) private readonly roles: UserRoleRepository,
    @Inject(MODERATION_LOG) private readonly log: ModerationLog,
    @Inject(TRANSACTION_RUNNER) private readonly transaction: TransactionRunner,
  ) {}

  async execute({
    operator,
    targetUserId,
  }: RevokeSuperAdminRequest): Promise<RevokeSuperAdminOutcome> {
    const target = await this.users.findById(targetUserId);
    if (!target) {
      throw new ResourceNotFoundException(`User ${targetUserId} not found`);
    }

    const role = await this.roles.findRoleOf(targetUserId);
    if (role.name !== 'super_admin') return 'not_super_admin';
    if ((await this.roles.countWithRole('super_admin')) <= 1) {
      throw new LastSuperAdminException();
    }

    return this.transaction.run(async () => {
      const revoked = await this.roles.revoke(targetUserId, 'super_admin');
      if (!revoked) return 'not_super_admin';

      await this.log.append(
        ModerationEntry.superAdminRevoked({
          id: UuidGenerator.Generate(),
          operator,
          targetUserId,
          at: new Date(),
        }),
      );
      return 'revoked';
    });
  }
}
