import { DomainException } from './Domain.exception';

/**
 * A social sign-in for an address an account already uses (signed up with a password): refused,
 * the person signs in with their password (decisions.md, 2026-12-04).
 */
export class OAuthEmailAlreadyUsedException extends DomainException {
  constructor(
    message: string = 'An account already uses this email: sign in with the password.',
  ) {
    super(message, 409);
  }
}
