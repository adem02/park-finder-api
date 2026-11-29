import { DomainException } from './Domain.exception';

export class CannotModerateSelfException extends DomainException {
  constructor(
    message: string = 'You cannot moderate yourself or your own content.',
  ) {
    super(message, 403);
  }
}
