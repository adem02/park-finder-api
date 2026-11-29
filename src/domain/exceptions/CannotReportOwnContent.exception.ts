import { DomainException } from './Domain.exception';

export class CannotReportOwnContentException extends DomainException {
  constructor(message: string = 'You cannot report your own content.') {
    super(message, 403);
  }
}
