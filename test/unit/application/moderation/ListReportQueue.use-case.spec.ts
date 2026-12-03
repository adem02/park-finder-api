import { ListReportQueueUseCase } from '../../../../src/application/moderation/ListReportQueue.use-case';
import type {
  ContentReportRepository,
  ReportedContent,
} from '../../../../src/application/gateway';
import { ActorVO } from '../../../../src/domain/value-objects/Actor.vo';
import { RoleVO } from '../../../../src/domain/value-objects/Role.vo';
import type { StoredRole } from '../../../../src/domain/types/role.types';

const actorWith = (role: StoredRole) =>
  ActorVO.create('actor-1', RoleVO.create(role));

const contentBy = (
  authorRole: StoredRole | null,
  n: number,
  authorId = `author-${n}`,
): ReportedContent => ({
  target: { kind: 'comment', parkingId: `p${n}`, commentId: `c${n}` },
  parkingName: `Parking ${n}`,
  commentContent: 'Texte',
  photoUrl: null,
  author: {
    id: authorId,
    username: `auteur${n}`,
    role: RoleVO.create(authorRole),
  },
  oldestReportedAt: new Date(`2026-11-30T10:0${n}:00.000Z`),
  reports: [
    {
      id: `r${n}`,
      reason: 'spam',
      details: null,
      reportedAt: new Date(`2026-11-30T10:0${n}:00.000Z`),
      reporter: { id: 'u9', username: 'voisin' },
    },
  ],
});

const setup = (page: ReportedContent[]) => {
  const reports = {
    findQueue: jest.fn().mockResolvedValue(page),
  } as unknown as jest.Mocked<ContentReportRepository>;
  return { useCase: new ListReportQueueUseCase(reports), reports };
};

describe('ListReportQueueUseCase', () => {
  it('should ask the repository for the actor’s scope, one more than the page size', async () => {
    const { useCase, reports } = setup([]);

    await useCase.execute({
      actor: actorWith('admin'),
      cursor: null,
      limit: 20,
    });

    expect(reports.findQueue).toHaveBeenCalledWith(
      { actionableAuthorRoles: ['user', 'moderator'], readOnlyAuthorRoles: [] },
      null,
      21,
    );
  });

  it('should mark each content actionable, or read-only for a super-admin’s content', async () => {
    const { useCase } = setup([
      contentBy(null, 1),
      contentBy('super_admin', 2),
    ]);

    const { items } = await useCase.execute({
      actor: actorWith('super_admin'),
      cursor: null,
      limit: 20,
    });

    expect(items.map((item) => item.access)).toEqual([
      'actionable',
      'read_only',
    ]);
  });

  it('should drop a content the actor may not see, even if the repository returned it', async () => {
    const { useCase } = setup([
      contentBy(null, 1),
      contentBy('moderator', 2),
      contentBy(null, 3, 'actor-1'),
    ]);

    const { items } = await useCase.execute({
      actor: actorWith('moderator'),
      cursor: null,
      limit: 20,
    });

    expect(items.map((item) => item.target.parkingId)).toEqual(['p1']);
  });

  it('should give the cursor of the last content shown when there is more', async () => {
    const { useCase } = setup([
      contentBy(null, 1),
      contentBy(null, 2),
      contentBy(null, 3),
    ]);

    const { items, nextCursor } = await useCase.execute({
      actor: actorWith('moderator'),
      cursor: null,
      limit: 2,
    });

    expect(items).toHaveLength(2);
    expect(nextCursor).toEqual({
      oldestReportedAt: new Date('2026-11-30T10:02:00.000Z'),
      parkingId: 'p2',
      commentId: 'c2',
      photoId: null,
    });
  });

  it('should give no cursor on the last page', async () => {
    const { useCase } = setup([contentBy(null, 1)]);

    const { nextCursor } = await useCase.execute({
      actor: actorWith('moderator'),
      cursor: null,
      limit: 2,
    });

    expect(nextCursor).toBeNull();
  });
});
