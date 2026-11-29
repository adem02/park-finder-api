import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import {
  MODERATION_LOG,
  USER_REPOSITORY,
} from '../../common/constants/injection-tokens.constants';
import { DrizzleUserRepository } from '../../infrastructure/orm/repositories/DrizzleUser.repository';
import { DrizzleModerationLog } from '../../infrastructure/orm/repositories/DrizzleModerationLog.repository';
import { AppointModeratorUseCase } from '../../application/moderation/AppointModerator.use-case';
import { RemoveModeratorUseCase } from '../../application/moderation/RemoveModerator.use-case';

/** Team routes under /admin. USER_ROLE_REPOSITORY and TRANSACTION_RUNNER come from CommonModule. */
@Module({
  controllers: [AdminController],
  providers: [
    { provide: USER_REPOSITORY, useClass: DrizzleUserRepository },
    { provide: MODERATION_LOG, useClass: DrizzleModerationLog },
    AppointModeratorUseCase,
    RemoveModeratorUseCase,
  ],
})
export class AdminModule {}
