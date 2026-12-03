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

export interface UndoModerationRequest {
  actor: ActorVO;
  target: ModeratableTarget;
  reason?: string;
}

/**
 * Undoes a moderation decision: a hidden comment or photo shows again, a parking is no longer "à
 * vérifier". Undoing (rule 10): the decision's author, or someone who outranks the rank its author
 * had **when deciding**. No decision: nothing changes (idempotent DELETE). A photo comes back only
 * if the parking shows fewer than 3: otherwise 409.
 */
@Injectable()
export class UndoModerationUseCase {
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
  }: UndoModerationRequest): Promise<void> {
    const content = await this.contents.find(target);
    if (!content) throw new ResourceNotFoundException(`No such ${target.kind}`);
    const { decision } = content;
    if (!decision) return;

    ModerationPolicy.assertCanUndo(actor, decision.author());

    await this.transaction.run(async () => {
      const outcome = await this.contents.undoDecision(
        target,
        PARKING_MAX_PHOTOS,
      );
      if (outcome === 'not_moderated') return;
      if (outcome === 'no_room') throw new ParkingPhotosFullException();

      await this.log.append(
        ModerationEntry.moderationUndone({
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
