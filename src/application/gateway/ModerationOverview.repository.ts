import type { Sanction } from '../../domain/entities/Sanction';
import type { ContentReportTarget } from '../../domain/types/content-report.types';
import type { ModerationDecisionVO } from '../../domain/value-objects/ModerationDecision.vo';
import type { RoleVO } from '../../domain/value-objects/Role.vo';
import type { PendingReport } from './ContentReport.repository';

/** Someone as moderation sees them: pseudonym and current rank (never the email). */
export interface OverviewPerson {
  id: string;
  username: string;
  role: RoleVO;
}

/** One content of a parking (the parking itself, a comment, a photo), as moderation sees it. */
export interface OverviewItem {
  target: ContentReportTarget;
  author: OverviewPerson;
  /** The decision it carries (hidden, "à vérifier"), or null. */
  decision: ModerationDecisionVO | null;
  deciderUsername: string | null;
  /** Oldest first. */
  pendingReports: PendingReport[];
}

/** A parking and all its contents, hidden ones included: what the team sees on its page. */
export interface ParkingModerationOverview {
  parking: OverviewItem;
  comments: OverviewItem[];
  photos: OverviewItem[];
}

export interface ActiveMuteItem {
  sanction: Sanction;
  person: OverviewPerson;
  issuerUsername: string | null;
}

/** Read models for the team's screens (never changed and saved back). */
export interface ModerationOverviewRepository {
  findForParking(parkingId: string): Promise<ParkingModerationOverview | null>;

  /** Mutes in force at `now`, the one ending soonest first (no end date last). */
  findActiveMutes(now: Date): Promise<ActiveMuteItem[]>;
}
