import { DomainException } from './Domain.exception';

/**
 * A muted person tries to comment or post a photo: the answer says why and until when (the API
 * checks it at write time, so calling it directly changes nothing: threat C1).
 */
export class MutedException extends DomainException {
  constructor(
    readonly reason: string,
    readonly endsAt: Date | null,
    readonly sanctionId: string,
  ) {
    super(
      endsAt
        ? `You cannot comment or post photos until ${endsAt.toISOString()}: ${reason}`
        : `You cannot comment or post photos: ${reason}`,
      403,
    );
  }
}
