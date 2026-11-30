import { Inject, Injectable } from '@nestjs/common';
import {
  MODERATED_CONTENT_REPOSITORY,
  MODERATION_LOG,
  TRANSACTION_RUNNER,
} from '../../common/constants/injection-tokens.constants';
import type {
  ModeratedContentRepository,
  ModerationLog,
  TransactionRunner,
} from '../gateway';
import { PARKING_MAX_PHOTOS } from '../../domain/constants/parking.constants';
import { ModerationEntry } from '../../domain/entities/ModerationEntry';
import { ParkingPhotosFullException } from '../../domain/exceptions/ParkingPhotosFull.exception';
import { ResourceNotFoundException } from '../../domain/exceptions/ResourceNotFound.exception';
import { ModerationPolicy } from '../../domain/policies/ModerationPolicy';
import type { ModeratableTarget } from '../../domain/types/content-moderation.types';
import { ActorVO } from '../../domain/value-objects/Actor.vo';
import { UuidGenerator } from '../../common/utils/UuidGenerator';

export interface RestoreContentRequest {
  actor: ActorVO;
  target: ModeratableTarget;
  reason?: string;
}

/**
 * Shows a hidden comment or photo again. Undoing a decision (rule 10): its author, or someone who
 * outranks the rank its author had **when deciding**. Not hidden: nothing changes (idempotent
 * DELETE). A photo comes back only if the parking shows fewer than 3: otherwise 409.
 */
@Injectable()
export class RestoreContentUseCase {
  constructor(
    @Inject(MODERATED_CONTENT_REPOSITORY)
    private readonly contents: ModeratedContentRepository,
    @Inject(MODERATION_LOG) private readonly log: ModerationLog,
    @Inject(TRANSACTION_RUNNER) private readonly transaction: TransactionRunner,
  ) {}

  async execute({
    actor,
    target,
    reason,
  }: RestoreContentRequest): Promise<void> {
    const content = await this.contents.find(target);
    if (!content) throw new ResourceNotFoundException(`No such ${target.kind}`);
    const { decision } = content;
    if (!decision) return;

    ModerationPolicy.assertCanUndo(actor, decision.author());

    await this.transaction.run(async () => {
      const outcome = await this.contents.restore(target, PARKING_MAX_PHOTOS);
      if (outcome === 'not_hidden') return;
      if (outcome === 'no_room') throw new ParkingPhotosFullException();

      await this.log.append(
        ModerationEntry.contentRestored({
          id: UuidGenerator.Generate(),
          actor,
          target: content.target,
          undone: decision,
          reason,
          at: new Date(),
        }),
      );
    });
  }
}
