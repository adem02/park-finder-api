import { DomainException } from './Domain.exception';

/** An end date must lie in the future: a capability that has already ended is not granted. */
export class InvalidCapabilityExpiryException extends DomainException {
  constructor(message: string = 'A capability must end in the future.') {
    super(message, 400);
  }
}
