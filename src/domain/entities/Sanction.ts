import {
  MUTE_DURATION_HOURS,
  SANCTION_REASON_MAX_LENGTH,
  WARNING_VISIBLE_DAYS,
} from '../constants/sanction.constants';
import { InvalidSanctionException } from '../exceptions/InvalidSanction.exception';
import type { DecisionAuthor } from '../types/moderation.types';
import type { StoredRole } from '../types/role.types';
import type { MuteDuration, SanctionType } from '../types/sanction.types';
import { ActorVO } from '../value-objects/Actor.vo';
import { RoleVO } from '../value-objects/Role.vo';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

interface SanctionProps {
  id: string;
  userId: string;
  type: SanctionType;
  reason: string;
  startsAt: Date;
  /** Null for a warning, and for a mute with no end date (super-admin only). */
  endsAt: Date | null;
  issuedBy: string;
  /** The issuer's rank **when sanctioning** (rule 10: a snapshot). */
  issuedByRole: StoredRole;
  liftedAt: Date | null;
  liftedBy: string | null;
  liftReason: string | null;
}

/**
 * A measure against a person. Whether it is in force is **computed** from its dates, never kept as
 * a state to update (rule 7, threat C6): an expired mute stops blocking by itself.
 */
export class Sanction {
  private constructor(private readonly props: SanctionProps) {}

  static warning(input: {
    id: string;
    userId: string;
    issuer: ActorVO;
    reason: string;
    at: Date;
  }): Sanction {
    return Sanction.issue({ ...input, type: 'warning', endsAt: null });
  }

  /** The duration is checked against the issuer's rank by ModerationPolicy.assertCanMuteFor. */
  static mute(input: {
    id: string;
    userId: string;
    issuer: ActorVO;
    duration: MuteDuration;
    reason: string;
    at: Date;
  }): Sanction {
    const hours = MUTE_DURATION_HOURS[input.duration];
    return Sanction.issue({
      ...input,
      type: 'mute',
      endsAt:
        hours === null ? null : new Date(input.at.getTime() + hours * HOUR_MS),
    });
  }

  static reconstitute(props: SanctionProps): Sanction {
    return new Sanction(props);
  }

  private static issue(input: {
    id: string;
    userId: string;
    issuer: ActorVO;
    type: SanctionType;
    reason: string;
    at: Date;
    endsAt: Date | null;
  }): Sanction {
    const role = input.issuer.role.name;
    if (role === 'user') {
      throw new InvalidSanctionException('Only the team sanctions.');
    }
    const reason = input.reason.trim();
    if (reason.length === 0 || reason.length > SANCTION_REASON_MAX_LENGTH) {
      throw new InvalidSanctionException(
        `A reason is required, at most ${SANCTION_REASON_MAX_LENGTH} characters long.`,
      );
    }

    return new Sanction({
      id: input.id,
      userId: input.userId,
      type: input.type,
      reason,
      startsAt: input.at,
      endsAt: input.endsAt,
      issuedBy: input.issuer.userId,
      issuedByRole: role,
      liftedAt: null,
      liftedBy: null,
      liftReason: null,
    });
  }

  get id(): string {
    return this.props.id;
  }
  get userId(): string {
    return this.props.userId;
  }
  get type(): SanctionType {
    return this.props.type;
  }
  get reason(): string {
    return this.props.reason;
  }
  get startsAt(): Date {
    return this.props.startsAt;
  }
  get endsAt(): Date | null {
    return this.props.endsAt;
  }
  get issuedBy(): string {
    return this.props.issuedBy;
  }
  get issuedByRole(): StoredRole {
    return this.props.issuedByRole;
  }
  get liftedAt(): Date | null {
    return this.props.liftedAt;
  }
  get liftedBy(): string | null {
    return this.props.liftedBy;
  }
  get liftReason(): string | null {
    return this.props.liftReason;
  }

  /** A mute in force: neither lifted nor expired. A warning never blocks anything. */
  isActiveMute(now: Date): boolean {
    return this.type === 'mute' && this.isInForce(now);
  }

  /** Neither lifted nor expired (a warning has no end: in force until lifted). */
  isInForce(now: Date): boolean {
    if (this.liftedAt !== null) return false;
    return this.endsAt === null || this.endsAt.getTime() > now.getTime();
  }

  /** Shown in the person's "Modération" panel: a mute in force, or a warning of the last 30 days. */
  isShownToTheirTarget(now: Date): boolean {
    if (this.type === 'mute') return this.isActiveMute(now);
    return (
      this.liftedAt === null &&
      now.getTime() - this.startsAt.getTime() < WARNING_VISIBLE_DAYS * DAY_MS
    );
  }

  /** Who may lift it is decided against this (ModerationPolicy.canUndo, rule 10). */
  issuer(): DecisionAuthor {
    return { userId: this.issuedBy, role: RoleVO.create(this.issuedByRole) };
  }
}
