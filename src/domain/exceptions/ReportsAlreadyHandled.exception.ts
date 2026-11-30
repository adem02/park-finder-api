import { DomainException } from './Domain.exception';

/** None of the chosen reports is pending any more: someone else decided first. */
export class ReportsAlreadyHandledException extends DomainException {
  constructor(
    message: string = 'These reports were already handled by someone else.',
  ) {
    super(message, 409);
  }
}
