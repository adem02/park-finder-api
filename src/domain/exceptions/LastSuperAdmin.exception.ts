import { DomainException } from './Domain.exception';

export class LastSuperAdminException extends DomainException {
  constructor(
    message: string = 'Refused: this is the last super-admin. Appoint another super-admin first.',
  ) {
    super(message, 409);
  }
}
