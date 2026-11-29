import { DomainException } from './Domain.exception';

export class CannotUndoDecisionException extends DomainException {
  constructor(
    message: string = 'Only the author of this decision, or someone of a higher rank, can undo it.',
  ) {
    super(message, 403);
  }
}
