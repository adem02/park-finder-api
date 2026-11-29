import { ModerationEntry } from '../../domain/entities/ModerationEntry';

/** The audit log can only grow: there is deliberately no way to change or delete an entry. */
export interface ModerationLog {
  append(entry: ModerationEntry): Promise<void>;
}
