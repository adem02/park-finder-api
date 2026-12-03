import { DomainException } from './Domain.exception';

/** One mute at a time: to change its length, lift it, then mute again (decisions.md, PR 8). */
export class AlreadyMutedException extends DomainException {
  constructor(readonly endsAt: Date | null) {
    super(
      endsAt
        ? `This person is already muted until ${endsAt.toISOString()}.`
        : 'This person is already muted with no end date.',
      409,
    );
  }
}
