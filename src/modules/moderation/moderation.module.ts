import { Module } from '@nestjs/common';
import {
  CONTENT_REPORT_REPOSITORY,
  MODERATION_LOG,
} from '../../common/constants/injection-tokens.constants';
import { DismissReportsUseCase } from '../../application/moderation/DismissReports.use-case';
import { ListReportQueueUseCase } from '../../application/moderation/ListReportQueue.use-case';
import { DrizzleContentReportRepository } from '../../infrastructure/orm/repositories/DrizzleContentReport.repository';
import { DrizzleModerationLog } from '../../infrastructure/orm/repositories/DrizzleModerationLog.repository';
import { ModerationController } from './moderation.controller';

/** Team routes under /moderation. TRANSACTION_RUNNER comes from CommonModule. */
@Module({
  controllers: [ModerationController],
  providers: [
    {
      provide: CONTENT_REPORT_REPOSITORY,
      useClass: DrizzleContentReportRepository,
    },
    { provide: MODERATION_LOG, useClass: DrizzleModerationLog },
    ListReportQueueUseCase,
    DismissReportsUseCase,
  ],
})
export class ModerationModule {}
