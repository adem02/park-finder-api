import { Module } from '@nestjs/common';
import {
  CONTENT_REPORT_REPOSITORY,
  MODERATED_CONTENT_REPOSITORY,
  MODERATION_LOG,
} from '../../common/constants/injection-tokens.constants';
import { HideContentUseCase } from '../../application/moderation/HideContent.use-case';
import { RestoreContentUseCase } from '../../application/moderation/RestoreContent.use-case';
import { DrizzleModeratedContentRepository } from '../../infrastructure/orm/repositories/DrizzleModeratedContent.repository';
import { DismissReportsUseCase } from '../../application/moderation/DismissReports.use-case';
import { ListReportQueueUseCase } from '../../application/moderation/ListReportQueue.use-case';
import { DrizzleContentReportRepository } from '../../infrastructure/orm/repositories/DrizzleContentReport.repository';
import { DrizzleModerationLog } from '../../infrastructure/orm/repositories/DrizzleModerationLog.repository';
import { ModerationController } from './moderation.controller';

/** Team routes under /moderation. TRANSACTION_RUNNER and USER_ROLE_REPOSITORY come from CommonModule. */
@Module({
  controllers: [ModerationController],
  providers: [
    {
      provide: CONTENT_REPORT_REPOSITORY,
      useClass: DrizzleContentReportRepository,
    },
    { provide: MODERATION_LOG, useClass: DrizzleModerationLog },
    {
      provide: MODERATED_CONTENT_REPOSITORY,
      useClass: DrizzleModeratedContentRepository,
    },
    ListReportQueueUseCase,
    DismissReportsUseCase,
    HideContentUseCase,
    RestoreContentUseCase,
  ],
})
export class ModerationModule {}
