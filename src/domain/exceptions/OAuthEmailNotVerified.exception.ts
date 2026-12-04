import { DomainException } from './Domain.exception';

/**
 * A provider sign-in for an address an account already uses, but the provider did not verify it:
 * linking it would let anyone claim that account.
 */
export class OAuthEmailNotVerifiedException extends DomainException {
  constructor(
    message: string = 'An account already uses this email, and the provider did not verify it.',
  ) {
    super(message, 409);
  }
}
