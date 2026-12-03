import { DomainException } from './Domain.exception';

export class InvalidSanctionException extends DomainException {
  constructor(message: string) {
    super(message, 400);
  }
}
