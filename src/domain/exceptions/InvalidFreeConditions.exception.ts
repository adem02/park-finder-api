import { DomainException } from './Domain.exception';

/** The partial-free conditions do not hold together (400). */
export class InvalidFreeConditionsException extends DomainException {}
