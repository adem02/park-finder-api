import type { Sanction } from '../../domain/entities/Sanction';

/** A sanction as the team reads it back: who issued and who lifted it, by pseudonym. */
export interface SanctionHistoryItem {
  sanction: Sanction;
  issuerUsername: string | null;
  lifterUsername: string | null;
}

export interface SanctionRepository {
  /**
   * Inside a transaction: holds the person's row until it ends, so sanctions against one person
   * are decided one after the other ("one mute at a time" cannot be a unique index: being in force
   * depends on the time).
   */
  lockPerson(userId: string): Promise<void>;

  /** The person's sanctions not lifted (expired ones included: the domain decides what is in force). */
  findNotLifted(userId: string): Promise<Sanction[]>;

  insert(sanction: Sanction): Promise<void>;

  findById(id: string): Promise<Sanction | null>;

  /** Lifts it if not lifted yet (conditional write). False if someone lifted it first. */
  lift(
    id: string,
    liftedBy: string,
    reason: string | null,
    at: Date,
  ): Promise<boolean>;

  /** Every sanction of the person, the most recent first. */
  findHistory(userId: string): Promise<SanctionHistoryItem[]>;
}
