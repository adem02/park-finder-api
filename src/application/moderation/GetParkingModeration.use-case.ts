import { Inject, Injectable } from '@nestjs/common';
import { MODERATION_OVERVIEW_REPOSITORY } from '../../common/constants/injection-tokens.constants';
import type {
  ModerationOverviewRepository,
  OverviewItem,
  OverviewPerson,
} from '../gateway';
import {
  DELETED_USERNAME_PREFIX,
  SYSTEM_USER,
} from '../../domain/constants/user.constants';
import { ResourceNotFoundException } from '../../domain/exceptions/ResourceNotFound.exception';
import { ModerationPolicy } from '../../domain/policies/ModerationPolicy';
import { ActorVO } from '../../domain/value-objects/Actor.vo';

/**
 * One content of the parking with what the actor may do with it. The API answers "may I?" so the
 * PWA never copies the rank rules: it shows the buttons the API would accept (decisions.md, PR 10a).
 */
export interface ModeratedItemView extends OverviewItem {
  /** Apply a decision (hide, "à vérifier"), dismiss its reports: rank over the author (rule 2). */
  canModerate: boolean;
  /** Undo its decision: the decider, or a higher rank than theirs when deciding (rule 10). */
  canUndo: boolean;
  /** Warn or mute its author: rank over them, never the system account or a deleted account. */
  canSanctionAuthor: boolean;
}

export interface ParkingModerationView {
  parking: ModeratedItemView;
  comments: ModeratedItemView[];
  photos: ModeratedItemView[];
}

/** What the team sees on a parking page: every content, hidden ones included, with its rights. */
@Injectable()
export class GetParkingModerationUseCase {
  constructor(
    @Inject(MODERATION_OVERVIEW_REPOSITORY)
    private readonly overview: ModerationOverviewRepository,
  ) {}

  async execute({
    actor,
    parkingId,
  }: {
    actor: ActorVO;
    parkingId: string;
  }): Promise<ParkingModerationView> {
    const found = await this.overview.findForParking(parkingId);
    if (!found) throw new ResourceNotFoundException(`No parking ${parkingId}`);

    const view = (item: OverviewItem): ModeratedItemView => {
      const author = { userId: item.author.id, role: item.author.role };
      const canModerate = ModerationPolicy.canActOn(actor, author);
      return {
        ...item,
        // Reports on a content outside the actor's queue stay with the rank above (PR 6).
        pendingReports:
          ModerationPolicy.queueAccess(actor, author) === null
            ? []
            : item.pendingReports,
        canModerate,
        canUndo:
          item.decision !== null &&
          ModerationPolicy.canUndo(actor, item.decision.author()),
        canSanctionAuthor: canModerate && isSanctionable(item.author),
      };
    };

    return {
      parking: view(found.parking),
      comments: found.comments.map(view),
      photos: found.photos.map(view),
    };
  }
}

/** The system account and deleted accounts are never sanctioned (rule 12). */
const isSanctionable = (person: OverviewPerson): boolean =>
  person.id !== SYSTEM_USER.id &&
  !person.username.startsWith(DELETED_USERNAME_PREFIX);
