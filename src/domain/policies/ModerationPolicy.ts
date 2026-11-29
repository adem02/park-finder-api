import {
  MAX_MUTE_HOURS,
  MUTE_DURATION_HOURS,
} from '../constants/sanction.constants';
import { CannotModerateSelfException } from '../exceptions/CannotModerateSelf.exception';
import { CannotUndoDecisionException } from '../exceptions/CannotUndoDecision.exception';
import { DomainException } from '../exceptions/Domain.exception';
import { InsufficientRankException } from '../exceptions/InsufficientRank.exception';
import { MuteDurationNotAllowedException } from '../exceptions/MuteDurationNotAllowed.exception';
import { DecisionAuthor, ModerationTarget } from '../types/moderation.types';
import { MuteDuration } from '../types/sanction.types';
import { ActorVO } from '../value-objects/Actor.vo';

export class ModerationPolicy {
  static canActOn(actor: ActorVO, target: ModerationTarget): boolean {
    return ModerationPolicy.actOnRefusal(actor, target) === null;
  }

  static assertCanActOn(actor: ActorVO, target: ModerationTarget): void {
    ModerationPolicy.throwIf(ModerationPolicy.actOnRefusal(actor, target));
  }

  static canMuteFor(actor: ActorVO, duration: MuteDuration): boolean {
    return ModerationPolicy.muteRefusal(actor, duration) === null;
  }

  static assertCanMuteFor(actor: ActorVO, duration: MuteDuration): void {
    ModerationPolicy.throwIf(ModerationPolicy.muteRefusal(actor, duration));
  }

  static canUndo(actor: ActorVO, author: DecisionAuthor): boolean {
    return ModerationPolicy.undoRefusal(actor, author) === null;
  }

  static assertCanUndo(actor: ActorVO, author: DecisionAuthor): void {
    ModerationPolicy.throwIf(ModerationPolicy.undoRefusal(actor, author));
  }

  private static actOnRefusal(
    actor: ActorVO,
    target: ModerationTarget,
  ): DomainException | null {
    if (actor.userId === target.userId)
      return new CannotModerateSelfException();
    if (!actor.role.outranks(target.role))
      return new InsufficientRankException();

    return null;
  }

  private static muteRefusal(
    actor: ActorVO,
    duration: MuteDuration,
  ): DomainException | null {
    const cap = MAX_MUTE_HOURS[actor.role.name];
    if (cap === null) return null;

    const hours = MUTE_DURATION_HOURS[duration];
    if (hours === null || hours > cap)
      return new MuteDurationNotAllowedException();

    return null;
  }

  private static undoRefusal(
    actor: ActorVO,
    author: DecisionAuthor,
  ): DomainException | null {
    if (actor.userId === author.userId) return null;
    if (actor.role.outranks(author.role)) return null;

    return new CannotUndoDecisionException();
  }

  private static throwIf(refusal: DomainException | null): void {
    if (refusal) throw refusal;
  }
}
