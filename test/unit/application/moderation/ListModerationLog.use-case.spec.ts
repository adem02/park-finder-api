import { ListModerationLogUseCase } from '../../../../src/application/moderation/ListModerationLog.use-case';
import type {
  ModerationLogItem,
  ModerationLogReader,
} from '../../../../src/application/gateway';
import { ActorVO } from '../../../../src/domain/value-objects/Actor.vo';
import { RoleVO } from '../../../../src/domain/value-objects/Role.vo';
import type { StoredRole } from '../../../../src/domain/types/role.types';

const actorWith = (role: StoredRole, userId = 'actor-1') =>
  ActorVO.create(userId, RoleVO.create(role));

const entryBy = (actorId: string, n: number): ModerationLogItem => ({
  id: `log-${n}`,
  action: 'comment.hidden',
  actor: { id: actorId, username: actorId, role: 'moderator' },
  target: {
    type: 'comment',
    id: `c${n}`,
    username: null,
    parkingId: 'p1',
    parkingName: 'Parking Erlon',
  },
  reason: null,
  metadata: { parkingId: 'p1', reasonCode: 'spam', closedReports: '1' },
  createdAt: new Date(`2026-11-30T10:0${n}:00.000Z`),
});

const setup = (page: ModerationLogItem[]) => {
  const log = {
    findPage: jest.fn().mockResolvedValue(page),
  } as unknown as jest.Mocked<ModerationLogReader>;
  return { useCase: new ListModerationLogUseCase(log), log };
};

const NO_FILTER = { person: null, action: null };

describe('ListModerationLogUseCase', () => {
  it('should ask for a moderator’s own entries, one more than the page size', async () => {
    const { useCase, log } = setup([]);

    await useCase.execute({
      actor: actorWith('moderator', 'modo'),
      filters: { person: 'u9', action: 'user.muted' },
      cursor: null,
      limit: 20,
    });

    expect(log.findPage).toHaveBeenCalledWith(
      { kind: 'own', actorId: 'modo' },
      { person: 'u9', action: 'user.muted' },
      null,
      21,
    );
  });

  it('should give the next cursor from the last entry shown when there is more', async () => {
    const { useCase } = setup([
      entryBy('a', 3),
      entryBy('a', 2),
      entryBy('a', 1),
    ]);

    const { items, nextCursor } = await useCase.execute({
      actor: actorWith('admin'),
      filters: NO_FILTER,
      cursor: null,
      limit: 2,
    });

    expect(items.map((item) => item.id)).toEqual(['log-3', 'log-2']);
    expect(nextCursor).toEqual({
      createdAt: new Date('2026-11-30T10:02:00.000Z'),
      id: 'log-2',
    });
  });

  it('should end the pages when nothing is left', async () => {
    const { useCase } = setup([entryBy('a', 1)]);

    const { nextCursor } = await useCase.execute({
      actor: actorWith('admin'),
      filters: NO_FILTER,
      cursor: null,
      limit: 2,
    });

    expect(nextCursor).toBeNull();
  });

  it('should never let out an entry outside the actor’s scope, even if the repository returns it', async () => {
    const { useCase } = setup([entryBy('modo', 2), entryBy('someone-else', 1)]);

    const { items } = await useCase.execute({
      actor: actorWith('moderator', 'modo'),
      filters: NO_FILTER,
      cursor: null,
      limit: 10,
    });

    expect(items.map((item) => item.actor.id)).toEqual(['modo']);
  });
});
