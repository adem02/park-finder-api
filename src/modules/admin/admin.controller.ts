import { Body, Controller, Delete, HttpCode, Param, Put } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AppointModeratorUseCase } from '../../application/moderation/AppointModerator.use-case';
import { RemoveModeratorUseCase } from '../../application/moderation/RemoveModerator.use-case';
import { ActorVO } from '../../domain/value-objects/Actor.vo';
import { CurrentActor } from '../auth/decorators/current-actor.decorator';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import { ModeratorChangeInputDTO } from './dto/ModeratorChange.dto';

@ApiTags('Admin')
@ApiBearerAuth()
@Controller('admin')
export class AdminController {
  constructor(
    private readonly appointModerator: AppointModeratorUseCase,
    private readonly removeModerator: RemoveModeratorUseCase,
  ) {}

  @Put('moderators/:userId')
  @RequirePermission('moderators.manage')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Make a user a moderator (idempotent: already a moderator changes nothing)',
  })
  @ApiNoContentResponse()
  @ApiForbiddenResponse({ description: 'Missing permission, rank or self' })
  @ApiNotFoundResponse()
  @ApiConflictResponse({ description: 'The user has another team role' })
  async appoint(
    @CurrentActor() actor: ActorVO,
    @Param('userId') userId: string,
    @Body() body: ModeratorChangeInputDTO,
  ): Promise<void> {
    await this.appointModerator.execute({
      actor,
      targetUserId: userId,
      reason: body.reason,
    });
  }

  @Delete('moderators/:userId')
  @RequirePermission('moderators.manage')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Take the moderator role back (idempotent: not a moderator changes nothing)',
  })
  @ApiNoContentResponse()
  @ApiForbiddenResponse({ description: 'Missing permission, rank or self' })
  @ApiNotFoundResponse()
  @ApiConflictResponse({ description: 'The user has another team role' })
  async remove(
    @CurrentActor() actor: ActorVO,
    @Param('userId') userId: string,
    @Body() body: ModeratorChangeInputDTO,
  ): Promise<void> {
    await this.removeModerator.execute({
      actor,
      targetUserId: userId,
      reason: body.reason,
    });
  }
}
