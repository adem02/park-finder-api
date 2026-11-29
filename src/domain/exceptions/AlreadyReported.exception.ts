import { DomainException } from './Domain.exception';

export class AlreadyReportedException extends DomainException {
  constructor(
    message: string = 'You already reported this, and the team has not handled it yet.',
  ) {
    super(message, 409);
  }
}
