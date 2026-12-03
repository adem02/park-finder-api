import { ListModerationLogUseCase } from '../../application/moderation/ListModerationLog.use-case';
import { MODERATION_LOG_DEFAULT_LIMIT } from '../../domain/constants/moderation.constants';
import {
  decodeModerationLogCursor,
  ModerationLogOutputDTO,
  ModerationLogQueryDTO,
} from './dto/ModerationLog.dto';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { DismissReportsUseCase } from '../../application/moderation/DismissReports.use-case';
import { ListReportQueueUseCase } from '../../application/moderation/ListReportQueue.use-case';
import { ModerateContentUseCase } from '../../application/moderation/ModerateContent.use-case';
import { UndoModerationUseCase } from '../../application/moderation/UndoModeration.use-case';
import { IssueSanctionUseCase } from '../../application/sanction/IssueSanction.use-case';
import { LiftSanctionUseCase } from '../../application/sanction/LiftSanction.use-case';
import { ListUserSanctionsUseCase } from '../../application/sanction/ListUserSanctions.use-case';
import { ListActiveMutesUseCase } from '../../application/sanction/ListActiveMutes.use-case';
import { GetParkingModerationUseCase } from '../../application/moderation/GetParkingModeration.use-case';
import {
  ActiveMuteDTO,
  ParkingModerationOutputDTO,
} from './dto/ModerationOverview.dto';
import {
  IssuedSanctionOutputDTO,
  LiftSanctionInputDTO,
  MuteInputDTO,
  SanctionHistoryItemDTO,
  WarnInputDTO,
} from './dto/Sanction.dto';
import {
  FlagParkingInputDTO,
  ModerateContentInputDTO,
  UndoModerationInputDTO,
} from './dto/ModerateContent.dto';
import { REPORT_QUEUE_DEFAULT_LIMIT } from '../../domain/constants/content-report.constants';
import { ActorVO } from '../../domain/value-objects/Actor.vo';
import { CurrentActor } from '../auth/decorators/current-actor.decorator';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import { DismissReportsInputDTO } from './dto/DismissReports.dto';
import {
  ReportQueueOutputDTO,
  ReportQueueQueryDTO,
  decodeReportQueueCursor,
} from './dto/ReportQueue.dto';

/** Team routes under /moderation: denied by default, each one names its permission. */
@ApiTags('Moderation')
@ApiBearerAuth()
@Controller('moderation')
export class ModerationController {
  constructor(
    private readonly listReportQueue: ListReportQueueUseCase,
    private readonly dismissReports: DismissReportsUseCase,
    private readonly moderateContent: ModerateContentUseCase,
    private readonly undoModeration: UndoModerationUseCase,
    private readonly issueSanction: IssueSanctionUseCase,
    private readonly liftSanction: LiftSanctionUseCase,
    private readonly listUserSanctions: ListUserSanctionsUseCase,
    private readonly getParkingModeration: GetParkingModerationUseCase,
    private readonly listActiveMutes: ListActiveMutesUseCase,
    private readonly listModerationLog: ListModerationLogUseCase,
  ) {}

  @Get('log')
  @RequirePermission('moderation_log.read')
  @ApiOperation({
    summary:
      'The audit log, newest first: a moderator reads his own entries, an admin and a super-admin all',
  })
  @ApiOkResponse({ type: ModerationLogOutputDTO })
  @ApiBadRequestResponse({ description: 'Invalid cursor or filter' })
  @ApiForbiddenResponse({ description: 'Not in the team' })
  async log(
    @CurrentActor() actor: ActorVO,
    @Query() query: ModerationLogQueryDTO,
  ): Promise<ModerationLogOutputDTO> {
    const cursor = query.cursor
      ? decodeModerationLogCursor(query.cursor)
      : null;
    if (query.cursor && !cursor)
      throw new BadRequestException('Invalid cursor');

    return new ModerationLogOutputDTO(
      await this.listModerationLog.execute({
        actor,
        filters: { person: query.person ?? null, action: query.action ?? null },
        cursor,
        limit: query.limit ?? MODERATION_LOG_DEFAULT_LIMIT,
      }),
    );
  }

  @Get('reports')
  @RequirePermission('reports.review')
  @ApiOperation({
    summary:
      'Reported contents waiting for a decision, oldest first, within the actor’s rank',
  })
  @ApiOkResponse({ type: ReportQueueOutputDTO })
  @ApiForbiddenResponse({ description: 'Not in the team' })
  async queue(
    @CurrentActor() actor: ActorVO,
    @Query() query: ReportQueueQueryDTO,
  ): Promise<ReportQueueOutputDTO> {
    const cursor = query.cursor ? decodeReportQueueCursor(query.cursor) : null;
    if (query.cursor && !cursor)
      throw new BadRequestException('Invalid cursor');

    return new ReportQueueOutputDTO(
      await this.listReportQueue.execute({
        actor,
        cursor,
        limit: query.limit ?? REPORT_QUEUE_DEFAULT_LIMIT,
      }),
    );
  }

  @Post('reports/dismissals')
  @RequirePermission('reports.review')
  @HttpCode(204)
  @ApiOperation({
    summary:
      '“Classer sans suite”: dismiss the reports seen on one content, with no action on it',
  })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({
    description: 'Reports of several contents, or none',
  })
  @ApiForbiddenResponse({
    description: 'Missing permission, rank, or own content',
  })
  @ApiNotFoundResponse({ description: 'No such reports' })
  @ApiConflictResponse({ description: 'Already handled by someone else' })
  async dismiss(
    @CurrentActor() actor: ActorVO,
    @Body() body: DismissReportsInputDTO,
  ): Promise<void> {
    await this.dismissReports.execute({
      actor,
      reportIds: body.reportIds,
      reason: body.reason,
    });
  }

  @Put('comments/:commentId/hidden')
  @RequirePermission('comment.hide')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Hide a comment (idempotent): closes its pending reports, the author sees the reason',
  })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({
    description: 'Reason not allowed, or "other" without a note',
  })
  @ApiForbiddenResponse({
    description: 'Missing permission, rank, or own content',
  })
  @ApiNotFoundResponse()
  async hideComment(
    @CurrentActor() actor: ActorVO,
    @Param('commentId') commentId: string,
    @Body() body: ModerateContentInputDTO,
  ): Promise<void> {
    await this.moderateContent.execute({
      actor,
      target: { kind: 'comment', commentId },
      reason: body.reason,
      note: body.note,
    });
  }

  @Delete('comments/:commentId/hidden')
  @RequirePermission('comment.restore')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Show a hidden comment again (idempotent): the decision’s author, or a higher rank than theirs',
  })
  @ApiNoContentResponse()
  @ApiForbiddenResponse({
    description: 'Missing permission, or decision of an equal or higher rank',
  })
  @ApiNotFoundResponse()
  async restoreComment(
    @CurrentActor() actor: ActorVO,
    @Param('commentId') commentId: string,
    @Body() body: UndoModerationInputDTO,
  ): Promise<void> {
    await this.undoModeration.execute({
      actor,
      target: { kind: 'comment', commentId },
      reason: body.reason,
    });
  }

  @Put('photos/:photoId/hidden')
  @RequirePermission('photo.hide')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Hide a photo (idempotent): it leaves the parking, its pending reports close',
  })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({
    description: 'Reason not allowed, or "other" without a note',
  })
  @ApiForbiddenResponse({
    description: 'Missing permission, rank, or own content',
  })
  @ApiNotFoundResponse()
  async hidePhoto(
    @CurrentActor() actor: ActorVO,
    @Param('photoId') photoId: string,
    @Body() body: ModerateContentInputDTO,
  ): Promise<void> {
    await this.moderateContent.execute({
      actor,
      target: { kind: 'photo', photoId },
      reason: body.reason,
      note: body.note,
    });
  }

  @Delete('photos/:photoId/hidden')
  @RequirePermission('photo.restore')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Show a hidden photo again (idempotent), if the parking shows fewer than 3',
  })
  @ApiNoContentResponse()
  @ApiForbiddenResponse({
    description: 'Missing permission, or decision of an equal or higher rank',
  })
  @ApiNotFoundResponse()
  @ApiConflictResponse({ description: 'The parking already shows 3 photos' })
  async restorePhoto(
    @CurrentActor() actor: ActorVO,
    @Param('photoId') photoId: string,
    @Body() body: UndoModerationInputDTO,
  ): Promise<void> {
    await this.undoModeration.execute({
      actor,
      target: { kind: 'photo', photoId },
      reason: body.reason,
    });
  }

  @Put('parkings/:parkingId/to-verify')
  @RequirePermission('parking.flag')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Mark a parking "à vérifier" (idempotent): it stays shown with a public banner (reason and note), its pending reports close',
  })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({
    description: 'Reason not allowed, or "other" without a note',
  })
  @ApiForbiddenResponse({
    description: 'Missing permission, rank, or own parking',
  })
  @ApiNotFoundResponse()
  async flagParking(
    @CurrentActor() actor: ActorVO,
    @Param('parkingId') parkingId: string,
    @Body() body: FlagParkingInputDTO,
  ): Promise<void> {
    await this.moderateContent.execute({
      actor,
      target: { kind: 'parking', parkingId },
      reason: body.reason,
      note: body.note,
    });
  }

  @Delete('parkings/:parkingId/to-verify')
  @RequirePermission('parking.flag')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Remove "à vérifier" (idempotent): the decision’s author, or a higher rank than theirs',
  })
  @ApiNoContentResponse()
  @ApiForbiddenResponse({
    description: 'Missing permission, or decision of an equal or higher rank',
  })
  @ApiNotFoundResponse()
  async unflagParking(
    @CurrentActor() actor: ActorVO,
    @Param('parkingId') parkingId: string,
    @Body() body: UndoModerationInputDTO,
  ): Promise<void> {
    await this.undoModeration.execute({
      actor,
      target: { kind: 'parking', parkingId },
      reason: body.reason,
    });
  }

  @Post('users/:userId/warnings')
  @RequirePermission('user.warn')
  @ApiOperation({
    summary:
      'Warn a person: no effect, shown to them for 30 days with the reason',
  })
  @ApiCreatedResponse({ type: IssuedSanctionOutputDTO })
  @ApiForbiddenResponse({ description: 'Missing permission, rank, or oneself' })
  @ApiNotFoundResponse({
    description: 'No such person (or the system account)',
  })
  async warn(
    @CurrentActor() actor: ActorVO,
    @Param('userId') userId: string,
    @Body() body: WarnInputDTO,
  ): Promise<IssuedSanctionOutputDTO> {
    const { id } = await this.issueSanction.execute({
      actor,
      targetUserId: userId,
      type: 'warning',
      reason: body.reason,
    });
    return new IssuedSanctionOutputDTO(id);
  }

  @Post('users/:userId/mutes')
  @RequirePermission('user.mute')
  @ApiOperation({
    summary:
      'Mute a person: no comment and no photo until the end; one mute at a time',
  })
  @ApiCreatedResponse({ type: IssuedSanctionOutputDTO })
  @ApiForbiddenResponse({
    description:
      'Missing permission, rank, oneself, or a duration beyond the role’s cap',
  })
  @ApiNotFoundResponse({
    description: 'No such person (or the system account)',
  })
  @ApiConflictResponse({
    description: 'Already muted: lift it first to change the length',
  })
  async mute(
    @CurrentActor() actor: ActorVO,
    @Param('userId') userId: string,
    @Body() body: MuteInputDTO,
  ): Promise<IssuedSanctionOutputDTO> {
    const { id } = await this.issueSanction.execute({
      actor,
      targetUserId: userId,
      type: 'mute',
      duration: body.duration,
      reason: body.reason,
    });
    return new IssuedSanctionOutputDTO(id);
  }

  @Put('sanctions/:sanctionId/lifted')
  @RequirePermission('sanction.lift')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Lift a sanction (idempotent): its issuer, or a higher rank than theirs; an accepted appeal is one',
  })
  @ApiNoContentResponse()
  @ApiForbiddenResponse({
    description: 'Missing permission, or issued by an equal or higher rank',
  })
  @ApiNotFoundResponse()
  async lift(
    @CurrentActor() actor: ActorVO,
    @Param('sanctionId') sanctionId: string,
    @Body() body: LiftSanctionInputDTO,
  ): Promise<void> {
    await this.liftSanction.execute({ actor, sanctionId, reason: body.reason });
  }

  @Get('users/:userId/sanctions')
  @RequirePermission('user.warn')
  @ApiOperation({
    summary:
      'A person’s sanctions, current and past, most recent first (within rank)',
  })
  @ApiOkResponse({ type: [SanctionHistoryItemDTO] })
  @ApiForbiddenResponse({ description: 'Missing permission, rank, or oneself' })
  @ApiNotFoundResponse()
  async sanctionsOf(
    @CurrentActor() actor: ActorVO,
    @Param('userId') userId: string,
  ): Promise<SanctionHistoryItemDTO[]> {
    const now = new Date();
    const history = await this.listUserSanctions.execute({
      actor,
      targetUserId: userId,
    });
    return history.map((item) => new SanctionHistoryItemDTO(item, now));
  }

  @Get('parkings/:parkingId')
  @RequirePermission('reports.review')
  @ApiOperation({
    summary:
      'What the team sees on a parking page: every content (hidden ones included), its pending reports, who decided, and what the actor may do',
  })
  @ApiOkResponse({ type: ParkingModerationOutputDTO })
  @ApiForbiddenResponse({ description: 'Not in the team' })
  @ApiNotFoundResponse()
  async parkingModeration(
    @CurrentActor() actor: ActorVO,
    @Param('parkingId') parkingId: string,
  ): Promise<ParkingModerationOutputDTO> {
    return new ParkingModerationOutputDTO(
      await this.getParkingModeration.execute({ actor, parkingId }),
    );
  }

  @Get('sanctions')
  @RequirePermission('user.warn')
  @ApiOperation({
    summary:
      'Mutes in force within the actor’s rank, the one ending soonest first',
  })
  @ApiOkResponse({ type: [ActiveMuteDTO] })
  @ApiForbiddenResponse({ description: 'Not in the team' })
  async activeMutes(@CurrentActor() actor: ActorVO): Promise<ActiveMuteDTO[]> {
    const mutes = await this.listActiveMutes.execute({ actor });
    return mutes.map((mute) => new ActiveMuteDTO(mute));
  }
}
