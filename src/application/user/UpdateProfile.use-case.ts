import { Inject, Injectable } from '@nestjs/common';
import { USER_REPOSITORY } from '../../common/constants/injection-tokens.constants';
import type {
  ProfileChanges,
  UserRepository,
} from '../gateway/User.repository';
import { ResourceNotFoundException } from '../../domain/exceptions/ResourceNotFound.exception';
import { UsernameAlreadyTakenException } from '../../domain/exceptions/UsernameAlreadyTaken.exception';

export interface UpdateProfileRequest {
  userId: string;
  /** New username; trimmed here, then the sign-up rules apply. */
  username?: string;
  /** Stop showing the photo (Google's): it is erased. */
  removePhoto?: boolean;
}

export interface UpdateProfileResponse {
  id: string;
  username: string;
  photoUrl: string | null;
}

/**
 * What a person can change about themselves (decisions.md, 2026-12-02): their username, and
 * removing the Google photo, so that someone who signed in with Google can stay anonymous. The
 * JWT only holds the id and every read joins `users`, so the new name shows everywhere at once.
 */
@Injectable()
export class UpdateProfileUseCase {
  constructor(
    @Inject(USER_REPOSITORY)
    private readonly userRepository: UserRepository,
  ) {}

  async execute(request: UpdateProfileRequest): Promise<UpdateProfileResponse> {
    const user = await this.userRepository.findById(request.userId);
    // The system account and deleted accounts have nobody behind them.
    if (!user || user.isSystem() || user.isDeleted()) {
      throw new ResourceNotFoundException(
        `User with ID ${request.userId} not found.`,
      );
    }

    const changes: ProfileChanges = {};
    let username = user.username;
    const wanted = request.username?.trim();
    if (wanted !== undefined && wanted !== user.username) {
      // Case-insensitive: « Ahmed » is taken if « ahmed » exists, except by oneself (« ahmed » → « Ahmed »).
      const owner = await this.userRepository.findByUsername(wanted);
      if (owner && owner.id !== user.id)
        throw new UsernameAlreadyTakenException();
      username = user.rename(wanted).username;
      changes.username = username;
    }
    const photoUrl = request.removePhoto ? null : (user.photoUrl ?? null);
    if (request.removePhoto && user.photoUrl) changes.removePhoto = true;

    await this.userRepository.updateProfile(user.id, changes);
    return { id: user.id, username, photoUrl };
  }
}
