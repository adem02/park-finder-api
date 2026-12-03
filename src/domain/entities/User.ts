import { PointsBalanceVO } from '../value-objects/PointsBalance.vo';
import { InvalidUsernameLengthException } from '../exceptions/InvalidUsernameLength.exception';
import { UsernameAlreadyTakenException } from '../exceptions/UsernameAlreadyTaken.exception';
import { UsernamePolicy } from '../policies/UsernamePolicy';
import {
  DELETED_USERNAME_PREFIX,
  SYSTEM_USER,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
} from '../constants/user.constants';

interface UserParams {
  id: string;
  username: string;
  pointsBalance: PointsBalanceVO;
  createdAt: Date;
  updatedAt?: Date;
  email?: string;
  photoUrl?: string;
}

export class User {
  private constructor(
    readonly id: string,
    readonly username: string,
    readonly pointsBalance: PointsBalanceVO,
    readonly createdAt: Date,
    readonly updatedAt?: Date,
    readonly email?: string,
    readonly photoUrl?: string,
  ) {}

  static create(params: UserParams): User {
    User.assertValidUsername(params.username);

    return new User(
      params.id,
      params.username,
      params.pointsBalance,
      params.createdAt,
      params.updatedAt,
      params.email,
      params.photoUrl,
    );
  }

  static reconstitute(params: UserParams) {
    return new User(
      params.id,
      params.username,
      params.pointsBalance,
      params.createdAt,
      params.updatedAt,
      params.email,
      params.photoUrl,
    );
  }

  /** Same rules as at sign-up (length, reserved names); the name is taken as given (trimmed by the caller). */
  rename(username: string): User {
    User.assertValidUsername(username);
    return new User(
      this.id,
      username,
      this.pointsBalance,
      this.createdAt,
      this.updatedAt,
      this.email,
      this.photoUrl,
    );
  }

  private static assertValidUsername(username: string): void {
    if (
      username.length < USERNAME_MIN_LENGTH ||
      username.length > USERNAME_MAX_LENGTH
    ) {
      throw new InvalidUsernameLengthException(
        'Username must be between 3 and 50 characters.',
      );
    }

    // Same answer as a taken username: "not available", without telling which names are reserved.
    if (UsernamePolicy.isReserved(username)) {
      throw new UsernameAlreadyTakenException('Username not available');
    }
  }

  /** A deleted (anonymized) account: its row stays, but nobody is behind it any more. */
  isDeleted(): boolean {
    return this.username.startsWith(DELETED_USERNAME_PREFIX);
  }

  /** The PlaceGratos system account: author of imported parkings, nobody can sign in to it. */
  isSystem(): boolean {
    return this.id === SYSTEM_USER.id;
  }
}
