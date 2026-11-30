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
  ) {}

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
}
