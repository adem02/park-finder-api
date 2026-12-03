import { DomainException } from './Domain.exception';

/** A decision covers the reports of one content, at least one, without duplicates. */
export class InvalidReportSelectionException extends DomainException {
  constructor(message: string) {
    super(message, 400);
  }
}
