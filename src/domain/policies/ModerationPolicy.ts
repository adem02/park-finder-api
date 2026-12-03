import {
  MAX_MUTE_HOURS,
  MUTE_DURATION_HOURS,
} from '../constants/sanction.constants';
import { CannotModerateSelfException } from '../exceptions/CannotModerateSelf.exception';
import { CannotUndoDecisionException } from '../exceptions/CannotUndoDecision.exception';
import { DomainException } from '../exceptions/Domain.exception';
import { InsufficientRankException } from '../exceptions/InsufficientRank.exception';
import { MuteDurationNotAllowedException } from '../exceptions/MuteDurationNotAllowed.exception';
import { ROLE_RANK, STORED_ROLES } from '../constants/role.constants';
import {
  APPOINTABLE_FROM,
  APPOINTMENT_PERMISSION,
} from '../constants/team.constants';
import { CapabilityForAdminsOnlyException } from '../exceptions/CapabilityForAdminsOnly.exception';
import { InvalidCapabilityExpiryException } from '../exceptions/InvalidCapabilityExpiry.exception';
import { CannotAppointMutedPersonException } from '../exceptions/CannotAppointMutedPerson.exception';
import { HasAnotherTeamRoleException } from '../exceptions/HasAnotherTeamRole.exception';
import type {
  ReportQueueAccess,
  ReportQueueScope,
} from '../types/content-report.types';
import {
  DecisionAuthor,
  ModerationLogScope,
  ModerationTarget,
} from '../types/moderation.types';
import type { RoleName, StoredRole } from '../types/role.types';
import type {
  AppointableRole,
  AppointmentTarget,
  TeamScope,
} from '../types/team.types';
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

  /**
   * Appointing someone to a role (decisions.md, PR 11): the permission for that role, a rank above
   * the person and never oneself (rule 2), a person whose current role leads there (a moderator is
   * promoted to admin, an admin is never made a moderator), and no mute in force (D7). Someone who
   * already has the role is the use case's no-op, not a refusal.
   */
  static canAppoint(
    actor: ActorVO,
    target: AppointmentTarget,
    role: AppointableRole,
  ): boolean {
    return ModerationPolicy.appointRefusal(actor, target, role) === null;
  }

  static assertCanAppoint(
    actor: ActorVO,
    target: AppointmentTarget,
    role: AppointableRole,
  ): void {
    ModerationPolicy.throwIf(
      ModerationPolicy.appointRefusal(actor, target, role),
    );
  }

  /** Taking a role back: the permission for that role, and a rank above the person (rule 2). */
  static canRemove(actor: ActorVO, target: ModerationTarget): boolean {
    return ModerationPolicy.removeRefusal(actor, target) === null;
  }

  static assertCanRemove(actor: ActorVO, target: ModerationTarget): void {
    ModerationPolicy.throwIf(ModerationPolicy.removeRefusal(actor, target));
  }

  /**
   * Granting or taking back a capability (decisions.md, PR 12): the super-admin only
   * (admins.manage, never re-delegated), never on oneself, on a lower rank (rule 2).
   */
  static assertCanManageCapabilities(
    actor: ActorVO,
    target: ModerationTarget,
  ): void {
    if (!actor.can('admins.manage')) throw new InsufficientRankException();
    ModerationPolicy.assertCanActOn(actor, target);
  }

  /** D5: only an admin receives a capability, and one that ends in the future. */
  static assertCanReceiveCapability(
    target: ModerationTarget,
    expiresAt: Date | null,
    now: Date,
  ): void {
    if (target.role.name !== 'admin')
      throw new CapabilityForAdminsOnlyException();
    if (expiresAt && expiresAt.getTime() <= now.getTime())
      throw new InvalidCapabilityExpiryException();
  }

  /**
   * Who sees whom in the « Équipe » tab: the super-admin (admins.manage) the whole team, super-admins
   * included; an admin with moderators.manage the moderators only (decisions.md, PR 11).
   */
  static teamScope(actor: ActorVO): TeamScope {
    if (actor.can('admins.manage')) return STORED_ROLES;
    return STORED_ROLES.filter((role) => ModerationPolicy.manages(actor, role));
  }

  /** teamScope for one member, by role: checked again on each member before it leaves. */
  static canSeeTeamMember(actor: ActorVO, role: StoredRole): boolean {
    return ModerationPolicy.teamScope(actor).includes(role);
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
    // sanctions.long: beyond 30 days, or with no end (super-admin, or an admin with the capability).
    if (actor.can('sanctions.long')) return null;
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

  private static appointRefusal(
    actor: ActorVO,
    target: AppointmentTarget,
    role: AppointableRole,
  ): DomainException | null {
    if (!actor.can(APPOINTMENT_PERMISSION[role]))
      return new InsufficientRankException();
    const rank = ModerationPolicy.actOnRefusal(actor, target);
    if (rank) return rank;
    if (
      !(APPOINTABLE_FROM[role] as readonly RoleName[]).includes(
        target.role.name,
      )
    )
      return new HasAnotherTeamRoleException();
    if (target.isMuted) return new CannotAppointMutedPersonException();

    return null;
  }

  private static removeRefusal(
    actor: ActorVO,
    target: ModerationTarget,
  ): DomainException | null {
    const role = target.role.name;
    if (role === 'user' || !ModerationPolicy.manages(actor, role))
      return new InsufficientRankException();

    return ModerationPolicy.actOnRefusal(actor, target);
  }

  /** Whether the actor appoints and removes this role (super-admin: workflow only, never here). */
  private static manages(actor: ActorVO, role: StoredRole): boolean {
    return role !== 'super_admin' && actor.can(APPOINTMENT_PERMISSION[role]);
  }

  private static throwIf(refusal: DomainException | null): void {
    if (refusal) throw refusal;
  }
}
