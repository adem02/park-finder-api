import { Inject, Injectable } from '@nestjs/common';
import { MODERATION_OVERVIEW_REPOSITORY } from '../../common/constants/injection-tokens.constants';
import type { ActiveMuteItem, ModerationOverviewRepository } from '../gateway';
import { ModerationPolicy } from '../../domain/policies/ModerationPolicy';
import { ActorVO } from '../../domain/value-objects/Actor.vo';

export interface ActiveMuteView extends ActiveMuteItem {
  /** Rule 10: its issuer, or a higher rank than theirs when sanctioning. */
  canLift: boolean;
}

/**
 * The mutes in force, for the admin's "Sanctions en cours": only people within the actor's rank
 * (never a peer, a higher rank, or oneself), each with whether the actor may lift it.
 */
@Injectable()
export class ListActiveMutesUseCase {
  constructor(
    @Inject(MODERATION_OVERVIEW_REPOSITORY)
    private readonly overview: ModerationOverviewRepository,
  ) {}

  async execute({ actor }: { actor: ActorVO }): Promise<ActiveMuteView[]> {
    const mutes = await this.overview.findActiveMutes(new Date());
    return mutes
      .filter((mute) =>
        ModerationPolicy.canActOn(actor, {
          userId: mute.person.id,
          role: mute.person.role,
        }),
      )
      .map((mute) => ({
        ...mute,
        canLift: ModerationPolicy.canUndo(actor, mute.sanction.issuer()),
      }));
  }
}
