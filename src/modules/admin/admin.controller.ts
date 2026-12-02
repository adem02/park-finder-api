import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AppointTeamMemberUseCase } from '../../application/moderation/AppointTeamMember.use-case';
import { ListTeamUseCase } from '../../application/moderation/ListTeam.use-case';
import { RemoveTeamMemberUseCase } from '../../application/moderation/RemoveTeamMember.use-case';
import { SearchUsersUseCase } from '../../application/moderation/SearchUsers.use-case';
import { ActorVO } from '../../domain/value-objects/Actor.vo';
import { CurrentActor } from '../auth/decorators/current-actor.decorator';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import {
  TeamOutputDTO,
  UserSearchOutputDTO,
  UserSearchQueryDTO,
} from './dto/Team.dto';
import { TeamChangeInputDTO } from './dto/TeamChange.dto';

/**
 * The « Équipe » tab: who is in the team, finding a person, appointing and removing moderators
 * (moderators.manage) and admins (admins.manage, super-admin only). Super-admins go through the
 * GitHub workflow, never here.
 */
@ApiTags('Admin')
@ApiBearerAuth()
@Controller('admin')
export class AdminController {
  constructor(
    private readonly appointTeamMember: AppointTeamMemberUseCase,
    private readonly removeTeamMember: RemoveTeamMemberUseCase,
    private readonly listTeam: ListTeamUseCase,
    private readonly searchUsers: SearchUsersUseCase,
  ) {}

  @Get('team')
  @RequirePermission('moderators.manage')
  @ApiOperation({
    summary:
      'The team members the caller may see: everyone for a super-admin, moderators for an admin',
  })
  @ApiOkResponse({ type: TeamOutputDTO })
  @ApiForbiddenResponse({ description: 'Missing permission' })
  async team(@CurrentActor() actor: ActorVO): Promise<TeamOutputDTO> {
    return new TeamOutputDTO(await this.listTeam.execute({ actor }));
  }

  @Get('users')
  @RequirePermission('moderators.manage')
  @ApiOperation({
    summary:
      'Find a person to appoint by the start of their username (never the email)',
  })
  @ApiOkResponse({ type: UserSearchOutputDTO })
  @ApiForbiddenResponse({ description: 'Missing permission' })
  async users(
    @CurrentActor() actor: ActorVO,
    @Query() query: UserSearchQueryDTO,
  ): Promise<UserSearchOutputDTO> {
    return new UserSearchOutputDTO(
      await this.searchUsers.execute({ actor, query: query.q }),
    );
  }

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
  @ApiConflictResponse({
    description: 'The user has another team role, or is muted right now',
  })
  async appointModerator(
    @CurrentActor() actor: ActorVO,
    @Param('userId') userId: string,
    @Body() body: TeamChangeInputDTO,
  ): Promise<void> {
    await this.appointTeamMember.execute({
      actor,
      targetUserId: userId,
      role: 'moderator',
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
  async removeModerator(
    @CurrentActor() actor: ActorVO,
    @Param('userId') userId: string,
    @Body() body: TeamChangeInputDTO,
  ): Promise<void> {
    await this.removeTeamMember.execute({
      actor,
      targetUserId: userId,
      role: 'moderator',
      reason: body.reason,
    });
  }

  @Put('admins/:userId')
  @RequirePermission('admins.manage')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Make a user or a moderator an admin (a moderator is promoted; idempotent)',
  })
  @ApiNoContentResponse()
  @ApiForbiddenResponse({ description: 'Missing permission, rank or self' })
  @ApiNotFoundResponse()
  @ApiConflictResponse({
    description: 'The user is a super-admin, or is muted right now',
  })
  async appointAdmin(
    @CurrentActor() actor: ActorVO,
    @Param('userId') userId: string,
    @Body() body: TeamChangeInputDTO,
  ): Promise<void> {
    await this.appointTeamMember.execute({
      actor,
      targetUserId: userId,
      role: 'admin',
      reason: body.reason,
    });
  }

  @Delete('admins/:userId')
  @RequirePermission('admins.manage')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Take the admin role back: they become a plain user (idempotent: not an admin changes nothing)',
  })
  @ApiNoContentResponse()
  @ApiForbiddenResponse({ description: 'Missing permission, rank or self' })
  @ApiNotFoundResponse()
  @ApiConflictResponse({ description: 'The user has another team role' })
  async removeAdmin(
    @CurrentActor() actor: ActorVO,
    @Param('userId') userId: string,
    @Body() body: TeamChangeInputDTO,
  ): Promise<void> {
    await this.removeTeamMember.execute({
      actor,
      targetUserId: userId,
      role: 'admin',
      reason: body.reason,
    });
  }
}
