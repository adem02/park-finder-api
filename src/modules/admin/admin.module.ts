import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import {
  MODERATION_LOG,
  SANCTION_REPOSITORY,
  TEAM_READER,
  USER_REPOSITORY,
} from '../../common/constants/injection-tokens.constants';
import { DrizzleUserRepository } from '../../infrastructure/orm/repositories/DrizzleUser.repository';
import { DrizzleModerationLog } from '../../infrastructure/orm/repositories/DrizzleModerationLog.repository';
import { DrizzleSanctionRepository } from '../../infrastructure/orm/repositories/DrizzleSanction.repository';
import { DrizzleTeamReader } from '../../infrastructure/orm/repositories/DrizzleTeamReader.repository';
import { AppointTeamMemberUseCase } from '../../application/moderation/AppointTeamMember.use-case';
import { ListTeamUseCase } from '../../application/moderation/ListTeam.use-case';
import { RemoveTeamMemberUseCase } from '../../application/moderation/RemoveTeamMember.use-case';
import { GrantCapabilityUseCase } from '../../application/moderation/GrantCapability.use-case';
import { RevokeCapabilityUseCase } from '../../application/moderation/RevokeCapability.use-case';
import { SearchUsersUseCase } from '../../application/moderation/SearchUsers.use-case';

/** Team routes under /admin. USER_ROLE_REPOSITORY and TRANSACTION_RUNNER come from CommonModule. */
@Module({
  controllers: [AdminController],
  providers: [
    { provide: USER_REPOSITORY, useClass: DrizzleUserRepository },
    { provide: MODERATION_LOG, useClass: DrizzleModerationLog },
    { provide: SANCTION_REPOSITORY, useClass: DrizzleSanctionRepository },
    { provide: TEAM_READER, useClass: DrizzleTeamReader },
    AppointTeamMemberUseCase,
    RemoveTeamMemberUseCase,
    ListTeamUseCase,
    SearchUsersUseCase,
    GrantCapabilityUseCase,
    RevokeCapabilityUseCase,
  ],
})
export class AdminModule {}
