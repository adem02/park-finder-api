import { RESERVED_USERNAMES } from '../constants/user.constants';

/** Look-alike characters, folded onto the letter they imitate (P1aceGrat0s → placegratos). */
const LOOK_ALIKES: Record<string, string> = {
  '4': 'a',
  '@': 'a',
  '3': 'e',
  i: 'l',
  '1': 'l',
  '|': 'l',
  '!': 'l',
  '0': 'o',
  '5': 's',
  $: 's',
  '7': 't',
};

/**
 * Which usernames nobody may take. Compared on a normalized form, so case, accents, separators
 * and look-alike characters do not get around it: "PIaceGratos" (capital i), "Place_Gratos",
 * "Placé-Gratos" and "P1aceGrat0s" are all PlaceGratos.
 * Limit: letters from other alphabets that look Latin (Cyrillic "а") are not folded.
 */
export class UsernamePolicy {
  static isReserved(username: string): boolean {
    const normalized = this.normalize(username);
    return (
      RESERVED_USERNAMES.containing.some((word) =>
        normalized.includes(this.normalize(word)),
      ) ||
      RESERVED_USERNAMES.startingWith.some((prefix) =>
        normalized.startsWith(this.normalize(prefix)),
      )
    );
  }

  /** For comparison only, never stored nor shown. */
  private static normalize(value: string): string {
    return (
      value
        // NFKD splits accents off their letter and folds compatibility forms (fullwidth letters).
        .normalize('NFKD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .replace(/./g, (char) => LOOK_ALIKES[char] ?? char)
        .replace(/[^a-z0-9]/g, '')
    );
  }
}
