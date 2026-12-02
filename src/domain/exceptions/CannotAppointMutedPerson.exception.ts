import { DomainException } from './Domain.exception';

/** D7: nobody joins the team while their voice is cut. Lift the mute first. */
export class CannotAppointMutedPersonException extends DomainException {
  constructor(
    message: string = 'This person is muted right now: lift the mute before appointing them.',
  ) {
    super(message, 409);
  }
}
