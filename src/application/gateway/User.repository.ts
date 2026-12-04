import { User } from '../../domain/entities/User';
import { UserStats } from '../../domain/types/user.types';

export interface ProfileChanges {
  username?: string;
  removePhoto?: boolean;
}

export interface UserRepository {
  findById(id: string): Promise<User | null>;
  /** Case-insensitive: « Ahmed » and « ahmed » are the same username. */
  findByUsername(username: string): Promise<User | null>;
  /** Case-insensitive, like the username. */
  findByEmail(email: string): Promise<User | null>;
  create(user: User): Promise<void>;
  /**
   * Edits what the person can change about themselves: the username, and removing the photo
   * (Google's). Throws UsernameAlreadyTakenException if another account took the name meanwhile.
   */
  updateProfile(id: string, changes: ProfileChanges): Promise<void>;
  updatePointsById(id: string, points: number): Promise<void>;
  /** Takes points back, never below 0. */
  withdrawPointsById(id: string, points: number): Promise<void>;
  deleteById(id: string): Promise<void>;
  /**
   * Account deletion, in one transaction: parkings go to `parkingsHeirId` (an existing account:
   * the system account, created by migration 0007), comments, badges,
   * leaderboard entries, credentials and sessions are deleted, and the user row is stripped of
   * anything identifying. Votes and availability reports stay, now anonymous, so other users'
   * parking scores do not change.
   */
  anonymize(id: string, parkingsHeirId: string): Promise<void>;
  findStatsByUserId(userId: string): Promise<UserStats>;
}
