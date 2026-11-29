import { DomainException } from './Domain.exception';

export class HasAnotherTeamRoleException extends DomainException {
  constructor(
    message: string = 'This person already has another team role: changing it is not done here.',
  ) {
    super(message, 409);
  }
}
