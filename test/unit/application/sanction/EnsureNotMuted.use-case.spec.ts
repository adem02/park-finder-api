import { EnsureNotMutedUseCase } from '../../../../src/application/sanction/EnsureNotMuted.use-case';
import { Sanction } from '../../../../src/domain/entities/Sanction';
import { MutedException } from '../../../../src/domain/exceptions/Muted.exception';
import { ActorVO } from '../../../../src/domain/value-objects/Actor.vo';
import { RoleVO } from '../../../../src/domain/value-objects/Role.vo';
import { muteBy, sanctionRepository } from './support';

const setup = (notLifted: Sanction[]) =>
  new EnsureNotMutedUseCase(
    sanctionRepository({
      findNotLifted: jest.fn().mockResolvedValue(notLifted),
    }),
  );

describe('EnsureNotMutedUseCase', () => {
  it('should refuse a muted person, with the reason, the end date and the reference', async () => {
    const mute = muteBy('modo-1', 'moderator', 5, { id: 'ref-42' });

    await expect(setup([mute]).execute('target-1')).rejects.toMatchObject({
      constructor: MutedException,
      reason: 'Insultes',
      endsAt: mute.endsAt,
      sanctionId: 'ref-42',
    });
  });

  it('should let through someone whose mute has expired (threat C6)', async () => {
    await expect(
      setup([muteBy('modo-1', 'moderator', -1)]).execute('target-1'),
    ).resolves.toBeUndefined();
  });

  it('should let through someone who was only warned', async () => {
    const warning = Sanction.warning({
      id: 'w',
      userId: 'target-1',
      issuer: ActorVO.create('modo-1', RoleVO.create('moderator')),
      reason: 'Rappel',
      at: new Date(),
    });

    await expect(setup([warning]).execute('target-1')).resolves.toBeUndefined();
  });
});
