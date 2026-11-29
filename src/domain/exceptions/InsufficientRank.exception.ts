import { DomainException } from './Domain.exception';

export class InsufficientRankException extends DomainException {
  constructor(
    message: string = 'You can only act on someone of a lower rank than yours.',
  ) {
    super(message, 403);
  }
}
