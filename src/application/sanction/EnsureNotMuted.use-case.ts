import { Inject, Injectable } from '@nestjs/common';
import { SANCTION_REPOSITORY } from '../../common/constants/injection-tokens.constants';
import type { SanctionRepository } from '../gateway';
import { MutedException } from '../../domain/exceptions/Muted.exception';

/**
 * Before writing a comment or a photo: a muted person is refused, with the reason and the end
 * date. Read from the database at write time, so calling the API directly changes nothing (threat
 * C1), and an expired mute stops blocking by itself (threat C6).
 */
@Injectable()
export class EnsureNotMutedUseCase {
  constructor(
    @Inject(SANCTION_REPOSITORY) private readonly sanctions: SanctionRepository,
  ) {}

  async execute(userId: string): Promise<void> {
    const now = new Date();
    const mute = (await this.sanctions.findNotLifted(userId)).find((sanction) =>
      sanction.isActiveMute(now),
    );
    if (mute) throw new MutedException(mute.reason, mute.endsAt, mute.id);
  }
}
