import { ApiProperty } from '@nestjs/swagger';
import type {
  ModeratedItemView,
  ParkingModerationView,
} from '../../../application/moderation/GetParkingModeration.use-case';
import type { ActiveMuteView } from '../../../application/sanction/ListActiveMutes.use-case';
import type { OverviewPerson } from '../../../application/gateway';
import { SYSTEM_USER } from '../../../domain/constants/user.constants';

const personDto = (person: OverviewPerson) => ({
  id: person.id,
  username: person.username,
  role: person.role.name,
});

class OverviewPersonDTO {
  @ApiProperty() id!: string;
  @ApiProperty({ description: 'Pseudonym, never the email' }) username!: string;
  @ApiProperty({ enum: ['user', 'moderator', 'admin', 'super_admin'] })
  role!: string;
}

class OverviewDecisionDTO {
  @ApiProperty({ enum: ['hidden', 'to_verify'] }) state!: string;
  @ApiProperty() reason!: string;
  @ApiProperty({ type: String, nullable: true }) note!: string | null;
  @ApiProperty() decidedAt!: Date;
  @ApiProperty({
    description: 'Who decided, with their rank at that moment (rule 10)',
  })
  decidedBy!: { id: string; username: string | null; role: string };
}

class OverviewReportDTO {
  @ApiProperty() id!: string;
  @ApiProperty() reason!: string;
  @ApiProperty({ type: String, nullable: true }) details!: string | null;
  @ApiProperty() reportedAt!: Date;
  @ApiProperty() reporter!: { id: string; username: string; isSystem: boolean };
}

export class ModeratedItemDTO {
  @ApiProperty() readonly kind: 'parking' | 'comment' | 'photo';
  @ApiProperty({ description: 'Parking, comment or photo id' })
  readonly id: string;
  @ApiProperty({ type: OverviewPersonDTO }) readonly author: OverviewPersonDTO;
  @ApiProperty({ type: OverviewDecisionDTO, nullable: true })
  readonly decision: OverviewDecisionDTO | null;
  @ApiProperty({
    type: [OverviewReportDTO],
    description:
      'Pending reports the actor may see (their queue scope), oldest first',
  })
  readonly pendingReports: OverviewReportDTO[];
  @ApiProperty({
    description: 'May hide / mark "à vérifier" / dismiss its reports',
  })
  readonly canModerate: boolean;
  @ApiProperty({ description: 'May undo its decision (rule 10)' })
  readonly canUndo: boolean;
  @ApiProperty({ description: 'May warn or mute its author' })
  readonly canSanctionAuthor: boolean;

  constructor(item: ModeratedItemView) {
    const { target } = item;
    this.kind = target.kind;
    this.id =
      target.kind === 'comment'
        ? target.commentId
        : target.kind === 'photo'
          ? target.photoId
          : target.parkingId;
    this.author = personDto(item.author);
    this.decision = item.decision
      ? {
          state: target.kind === 'parking' ? 'to_verify' : 'hidden',
          reason: item.decision.reason,
          note: item.decision.note,
          decidedAt: item.decision.decidedAt,
          decidedBy: {
            id: item.decision.decidedBy,
            username: item.deciderUsername,
            role: item.decision.decidedByRole,
          },
        }
      : null;
    this.pendingReports = item.pendingReports.map((report) => ({
      id: report.id,
      reason: report.reason,
      details: report.details,
      reportedAt: report.reportedAt,
      reporter: {
        ...report.reporter,
        isSystem: report.reporter.id === SYSTEM_USER.id,
      },
    }));
    this.canModerate = item.canModerate;
    this.canUndo = item.canUndo;
    this.canSanctionAuthor = item.canSanctionAuthor;
  }
}

export class ParkingModerationOutputDTO {
  @ApiProperty({ type: ModeratedItemDTO }) readonly parking: ModeratedItemDTO;
  @ApiProperty({
    type: [ModeratedItemDTO],
    description: 'All comments, hidden ones included',
  })
  readonly comments: ModeratedItemDTO[];
  @ApiProperty({
    type: [ModeratedItemDTO],
    description: 'All photos, hidden ones included',
  })
  readonly photos: ModeratedItemDTO[];

  constructor(view: ParkingModerationView) {
    this.parking = new ModeratedItemDTO(view.parking);
    this.comments = view.comments.map((item) => new ModeratedItemDTO(item));
    this.photos = view.photos.map((item) => new ModeratedItemDTO(item));
  }
}

export class ActiveMuteDTO {
  @ApiProperty() readonly id: string;
  @ApiProperty({ type: OverviewPersonDTO }) readonly person: OverviewPersonDTO;
  @ApiProperty() readonly reason: string;
  @ApiProperty() readonly startsAt: Date;
  @ApiProperty({ type: Date, nullable: true }) readonly endsAt: Date | null;
  @ApiProperty() readonly issuedBy: {
    id: string;
    username: string | null;
    role: string;
  };
  @ApiProperty({ description: 'May lift it (rule 10)' })
  readonly canLift: boolean;

  constructor(mute: ActiveMuteView) {
    this.id = mute.sanction.id;
    this.person = personDto(mute.person);
    this.reason = mute.sanction.reason;
    this.startsAt = mute.sanction.startsAt;
    this.endsAt = mute.sanction.endsAt;
    this.issuedBy = {
      id: mute.sanction.issuedBy,
      username: mute.issuerUsername,
      role: mute.sanction.issuedByRole,
    };
    this.canLift = mute.canLift;
  }
}
