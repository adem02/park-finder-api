import { DomainException } from './Domain.exception';

export class InvalidModerationDecisionException extends DomainException {
  constructor(message: string) {
    super(message, 400);
  }
}
