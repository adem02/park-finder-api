import { Inject, Injectable } from '@nestjs/common';
import {
  MODERATION_LOG,
  SANCTION_REPOSITORY,
  TRANSACTION_RUNNER,
} from '../../common/constants/injection-tokens.constants';
import type {
  ModerationLog,
  SanctionRepository,
  TransactionRunner,
} from '../gateway';
import { ModerationEntry } from '../../domain/entities/ModerationEntry';
import { ResourceNotFoundException } from '../../domain/exceptions/ResourceNotFound.exception';
import { ModerationPolicy } from '../../domain/policies/ModerationPolicy';
import { ActorVO } from '../../domain/value-objects/Actor.vo';
import { UuidGenerator } from '../../common/utils/UuidGenerator';

export interface LiftSanctionRequest {
  actor: ActorVO;
  sanctionId: string;
  /** "recours accepté" for an accepted appeal (decisions.md, P4 n° 5b). */
  reason?: string;
}

/**
 * Lifts a sanction before its end. Rule 10: its issuer, or someone who outranks the rank the
 * issuer had **when sanctioning**. Already lifted or expired: nothing changes (idempotent PUT).
 */
@Injectable()
export class LiftSanctionUseCase {
  constructor(
    @Inject(SANCTION_REPOSITORY) private readonly sanctions: SanctionRepository,
    @Inject(MODERATION_LOG) private readonly log: ModerationLog,
    @Inject(TRANSACTION_RUNNER) private readonly transaction: TransactionRunner,
  ) {}

  async execute({
    actor,
    sanctionId,
    reason,
  }: LiftSanctionRequest): Promise<void> {
    const sanction = await this.sanctions.findById(sanctionId);
    if (!sanction) throw new ResourceNotFoundException('No such sanction');

    const at = new Date();
    if (!sanction.isInForce(at)) return;
    ModerationPolicy.assertCanUndo(actor, sanction.issuer());

    await this.transaction.run(async () => {
      const note = reason?.trim() || null;
      if (!(await this.sanctions.lift(sanctionId, actor.userId, note, at)))
        return;

      await this.log.append(
        ModerationEntry.sanctionLifted({
          id: UuidGenerator.Generate(),
          actor,
          sanction,
          reason,
          at,
        }),
      );
    });
  }
}
