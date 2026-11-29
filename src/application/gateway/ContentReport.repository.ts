import { ContentReport } from '../../domain/entities/ContentReport';

export interface ContentReportRepository {
  /**
   * Stores a new report. False when this reporter already has a pending report on this target
   * (nothing is stored): the database settles concurrent attempts.
   */
  file(report: ContentReport): Promise<boolean>;
}
