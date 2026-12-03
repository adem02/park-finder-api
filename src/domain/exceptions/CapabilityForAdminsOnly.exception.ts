import { DomainException } from './Domain.exception';

/** D5: a capability goes to an admin only. A moderator who needs more becomes admin. */
export class CapabilityForAdminsOnlyException extends DomainException {
  constructor(
    message: string = 'Capabilities are granted to admins only: appoint this person admin first.',
  ) {
    super(message, 409);
  }
}
