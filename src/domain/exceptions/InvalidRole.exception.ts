import { DomainException } from './Domain.exception';

export class InvalidRoleException extends DomainException {
  constructor(message: string = 'The stored role is not a known role.') {
    super(message, 500);
  }
}
