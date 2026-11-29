import { DomainException } from './Domain.exception';

export class MuteDurationNotAllowedException extends DomainException {
  constructor(
    message: string = 'Your role does not allow this mute duration.',
  ) {
    super(message, 403);
  }
}
