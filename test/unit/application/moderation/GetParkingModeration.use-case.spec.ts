import { GetParkingModerationUseCase } from '../../../../src/application/moderation/GetParkingModeration.use-case';
import type {
  ModerationOverviewRepository,
  OverviewItem,
} from '../../../../src/application/gateway';
import type { StoredRole } from '../../../../src/domain/types/role.types';
import { ResourceNotFoundException } from '../../../../src/domain/exceptions/ResourceNotFound.exception';
import { ActorVO } from '../../../../src/domain/value-objects/Actor.vo';
import { ModerationDecisionVO } from '../../../../src/domain/value-objects/ModerationDecision.vo';
import { RoleVO } from '../../../../src/domain/value-objects/Role.vo';

const actorAs = (role: StoredRole, id = 'me') =>
  ActorVO.create(id, RoleVO.create(role));

const report = {
  id: 'r1',
  reason: 'spam' as const,
  details: null,
  reportedAt: new Date(),
  reporter: { id: 'u9', username: 'voisin' },
};

const comment = (
  authorRole: StoredRole | null,
  options: {
    authorId?: string;
    username?: string;
    decidedBy?: [string, StoredRole];
  } = {},
): OverviewItem => ({
  target: { kind: 'comment', parkingId: 'p1', commentId: 'c1' },
  author: {
    id: options.authorId ?? 'author-1',
    username: options.username ?? 'auteur',
    role: RoleVO.create(authorRole),
  },
  decision: options.decidedBy
    ? ModerationDecisionVO.reconstitute({
        decidedBy: options.decidedBy[0],
        decidedByRole: options.decidedBy[1],
        decidedAt: new Date(),
        reason: 'spam',
        note: null,
      })
    : null,
  deciderUsername: options.decidedBy ? 'quelqu’un' : null,
  pendingReports: [report],
});

const setup = (comments: OverviewItem[]) => {
  const overview: jest.Mocked<ModerationOverviewRepository> = {
    findForParking: jest.fn().mockResolvedValue({
      parking: comment(null),
      comments,
      photos: [],
    }),
    findActiveMutes: jest.fn(),
  };
  return new GetParkingModerationUseCase(overview);
};

describe('GetParkingModerationUseCase', () => {
  it('should let a moderator act on a user’s content, and show its reports', async () => {
    const view = await setup([comment(null)]).execute({
      actor: actorAs('moderator'),
      parkingId: 'p1',
    });

    expect(view.comments[0]).toMatchObject({
      canModerate: true,
      canSanctionAuthor: true,
      canUndo: false,
      pendingReports: [report],
    });
  });

  it('should give a moderator nothing on a peer’s content, reports included (they go up a rank)', async () => {
    const view = await setup([comment('moderator')]).execute({
      actor: actorAs('moderator'),
      parkingId: 'p1',
    });

    expect(view.comments[0]).toMatchObject({
      canModerate: false,
      canSanctionAuthor: false,
      pendingReports: [],
    });
  });

  it('should let an admin act on a moderator’s content', async () => {
    const view = await setup([comment('moderator')]).execute({
      actor: actorAs('admin'),
      parkingId: 'p1',
    });

    expect(view.comments[0].canModerate).toBe(true);
  });

  it.each<[StoredRole, string, StoredRole, boolean]>([
    ['moderator', 'me', 'moderator', true],
    ['moderator', 'other', 'moderator', false],
    ['admin', 'other', 'moderator', true],
    ['admin', 'other', 'super_admin', false],
  ])(
    'should let a %s undo a decision by %s (a %s then): %s (rule 10)',
    async (actorRole, decidedBy, decidedByRole, expected) => {
      const view = await setup([
        comment(null, { decidedBy: [decidedBy, decidedByRole] }),
      ]).execute({
        actor: actorAs(actorRole, 'me'),
        parkingId: 'p1',
      });

      expect(view.comments[0].canUndo).toBe(expected);
    },
  );

  it('should never offer to sanction the system account or a deleted account', async () => {
    const view = await setup([
      comment(null, {
        authorId: 'system-placegratos',
        username: 'PlaceGratos',
      }),
      comment(null, {
        authorId: 'd1',
        username: 'compte-supprime-0123456789ab',
      }),
    ]).execute({ actor: actorAs('super_admin'), parkingId: 'p1' });

    expect(
      view.comments.map((item) => [item.canModerate, item.canSanctionAuthor]),
    ).toEqual([
      [true, false],
      [true, false],
    ]);
  });

  it('should answer not found for an unknown parking', async () => {
    const overview: jest.Mocked<ModerationOverviewRepository> = {
      findForParking: jest.fn().mockResolvedValue(null),
      findActiveMutes: jest.fn(),
    };

    await expect(
      new GetParkingModerationUseCase(overview).execute({
        actor: actorAs('admin'),
        parkingId: 'x',
      }),
    ).rejects.toThrow(ResourceNotFoundException);
  });
});
