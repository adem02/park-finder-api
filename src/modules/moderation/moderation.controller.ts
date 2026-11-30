import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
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
}
