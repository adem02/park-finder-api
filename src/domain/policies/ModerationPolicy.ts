import {
  MAX_MUTE_HOURS,
  MUTE_DURATION_HOURS,
} from '../constants/sanction.constants';
import { CannotModerateSelfException } from '../exceptions/CannotModerateSelf.exception';
import { CannotUndoDecisionException } from '../exceptions/CannotUndoDecision.exception';
import { DomainException } from '../exceptions/Domain.exception';
import { InsufficientRankException } from '../exceptions/InsufficientRank.exception';
import { MuteDurationNotAllowedException } from '../exceptions/MuteDurationNotAllowed.exception';
import { ROLE_RANK } from '../constants/role.constants';
import type {
  ReportQueueAccess,
  ReportQueueScope,
} from '../types/content-report.types';
import {
  DecisionAuthor,
  ModerationLogScope,
  ModerationTarget,
} from '../types/moderation.types';
import type { RoleName } from '../types/role.types';
import type {
  ContentViewer,
  HideableKind,
} from '../types/content-moderation.types';
import { MuteDuration } from '../types/sanction.types';
import { ActorVO } from '../value-objects/Actor.vo';
import { RoleVO } from '../value-objects/Role.vo';

const ALL_ROLES = Object.keys(ROLE_RANK) as RoleName[];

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

  /**
   * Who reads comments or photos: hidden ones show to their author (the repository compares the
   * id) and to whoever may hide that kind of content (the team). Anonymous: visible only.
   */
  static viewerOf(actor: ActorVO | null, kind: HideableKind): ContentViewer {
    if (!actor) return { userId: null, seesHidden: false };
    return {
      userId: actor.userId,
      seesHidden: actor.can(kind === 'comment' ? 'comment.hide' : 'photo.hide'),
    };
  }

  /**
   * How a reported content shows in the actor's queue, given its author: `actionable` when the
   * actor may act on the author (rule 2), `read_only` for a super-admin's content seen by a
   * super-admin (nobody outranks them, own content included), null when it is not in their queue
   * (their own content, a peer's, or a higher rank's: it goes up to the rank above).
   */
  static queueAccess(
    actor: ActorVO,
    author: ModerationTarget,
  ): ReportQueueAccess | null {
    if (ModerationPolicy.canActOn(actor, author)) return 'actionable';
    if (
      actor.role.name === 'super_admin' &&
      author.role.name === 'super_admin'
    ) {
      return 'read_only';
    }
    return null;
  }

  /**
   * queueAccess as a filter on the author's role, for the repository: the same rule, without a
   * given author. Self needs no special case: one's own rank is never outranked, and a
   * super-admin's own content is read-only like any super-admin's.
   */
  static queueScope(actor: ActorVO): ReportQueueScope {
    const access = (name: RoleName) =>
      ModerationPolicy.queueAccess(actor, {
        userId: '',
        role: RoleVO.create(name === 'user' ? null : name),
      });
    return {
      actionableAuthorRoles: ALL_ROLES.filter(
        (name) => access(name) === 'actionable',
      ),
      readOnlyAuthorRoles: ALL_ROLES.filter(
        (name) => access(name) === 'read_only',
      ),
    };
  }

  /**
   * Who reads which log entries (moderation-domain.md): a moderator his own, an admin and a
   * super-admin all of them.
   */
  static logScope(actor: ActorVO): ModerationLogScope {
    return actor.role.outranks(RoleVO.create('moderator'))
      ? { kind: 'all' }
      : { kind: 'own', actorId: actor.userId };
  }

  /** logScope for one entry, by who wrote it: checked again on each entry before it leaves. */
  static canReadLogEntry(actor: ActorVO, entryActor: string): boolean {
    const scope = ModerationPolicy.logScope(actor);
    return scope.kind === 'all' || scope.actorId === entryActor;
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
