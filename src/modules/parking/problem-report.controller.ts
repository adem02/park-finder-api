import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ReportContentUseCase } from '../../application/report/ReportContent.use-case';
import type { DecodedToken } from '../../application/types/auth.types';
import { GetUser } from '../auth/decorators/get-user.decorator';
import {
  ContentItemProblemReportInputDTO,
  ParkingProblemReportInputDTO,
} from './dto/ProblemReport.dto';

/**
 * « Signaler un problème » (moderation reports). Not to be confused with POST /parkings/:id/report,
 * which reports available spots. Ten reports a minute at most per client.
 */
@ApiTags('Problem reports')
@ApiBearerAuth()
@Controller('parkings/:parkingId')
@Throttle({ default: { ttl: 60000, limit: 10 } })
export class ProblemReportController {
  constructor(private readonly reportContent: ReportContentUseCase) {}

  @Post('problem-reports')
  @HttpCode(204)
  @ApiOperation({ summary: 'Report a problem with a parking' })
  @ApiNoContentResponse()
  @ApiForbiddenResponse({ description: 'Your own parking' })
  @ApiNotFoundResponse()
  @ApiConflictResponse({ description: 'Already reported, still pending' })
  @ApiTooManyRequestsResponse()
  async reportParking(
    @GetUser() user: DecodedToken,
    @Param('parkingId') parkingId: string,
    @Body() body: ParkingProblemReportInputDTO,
  ): Promise<void> {
    await this.reportContent.execute({
      reporterId: user.userId,
      target: { kind: 'parking', parkingId },
      reason: body.reason,
      details: body.details,
    });
  }

  @Post('comments/:commentId/problem-reports')
  @HttpCode(204)
  @ApiOperation({ summary: 'Report a problem with a comment' })
  @ApiNoContentResponse()
  @ApiForbiddenResponse({ description: 'Your own comment' })
  @ApiNotFoundResponse()
  @ApiConflictResponse({ description: 'Already reported, still pending' })
  @ApiTooManyRequestsResponse()
  async reportComment(
    @GetUser() user: DecodedToken,
    @Param('parkingId') parkingId: string,
    @Param('commentId') commentId: string,
    @Body() body: ContentItemProblemReportInputDTO,
  ): Promise<void> {
    await this.reportContent.execute({
      reporterId: user.userId,
      target: { kind: 'comment', parkingId, commentId },
      reason: body.reason,
      details: body.details,
    });
  }

  @Post('photos/:photoId/problem-reports')
  @HttpCode(204)
  @ApiOperation({ summary: 'Report a problem with a photo' })
  @ApiNoContentResponse()
  @ApiForbiddenResponse({ description: 'Your own photo' })
  @ApiNotFoundResponse()
  @ApiConflictResponse({ description: 'Already reported, still pending' })
  @ApiTooManyRequestsResponse()
  async reportPhoto(
    @GetUser() user: DecodedToken,
    @Param('parkingId') parkingId: string,
    @Param('photoId') photoId: string,
    @Body() body: ContentItemProblemReportInputDTO,
  ): Promise<void> {
    await this.reportContent.execute({
      reporterId: user.userId,
      target: { kind: 'photo', parkingId, photoId },
      reason: body.reason,
      details: body.details,
    });
  }
}
