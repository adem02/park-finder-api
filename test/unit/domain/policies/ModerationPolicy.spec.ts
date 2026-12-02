import { ModerationPolicy } from '../../../../src/domain/policies/ModerationPolicy';
import { ActorVO } from '../../../../src/domain/value-objects/Actor.vo';
import { RoleVO } from '../../../../src/domain/value-objects/Role.vo';
import { RoleName } from '../../../../src/domain/types/role.types';
import { CannotModerateSelfException } from '../../../../src/domain/exceptions/CannotModerateSelf.exception';
import { InsufficientRankException } from '../../../../src/domain/exceptions/InsufficientRank.exception';
import { CannotAppointMutedPersonException } from '../../../../src/domain/exceptions/CannotAppointMutedPerson.exception';
import { HasAnotherTeamRoleException } from '../../../../src/domain/exceptions/HasAnotherTeamRole.exception';
import type { AppointableRole } from '../../../../src/domain/types/team.types';
import { CapabilityForAdminsOnlyException } from '../../../../src/domain/exceptions/CapabilityForAdminsOnly.exception';
import { InvalidCapabilityExpiryException } from '../../../../src/domain/exceptions/InvalidCapabilityExpiry.exception';

const roleOf = (name: RoleName): RoleVO =>
  RoleVO.create(name === 'user' ? null : name);

const actor = (name: RoleName, userId = 'actor-id'): ActorVO =>
  ActorVO.create(userId, roleOf(name));

const target = (name: RoleName, userId = 'target-id') => ({
  userId,
  role: roleOf(name),
});

const ROLES: RoleName[] = ['user', 'moderator', 'admin', 'super_admin'];

describe('ModerationPolicy', () => {
  describe('on someone else', () => {
    // Allowed only on a strictly lower rank.
    it.each<[RoleName, RoleName, boolean]>([
      ['user', 'user', false],
      ['user', 'moderator', false],
      ['user', 'admin', false],
      ['user', 'super_admin', false],
      ['moderator', 'user', true],
      ['moderator', 'moderator', false],
      ['moderator', 'admin', false],
      ['moderator', 'super_admin', false],
      ['admin', 'user', true],
      ['admin', 'moderator', true],
      ['admin', 'admin', false],
      ['admin', 'super_admin', false],
      ['super_admin', 'user', true],
      ['super_admin', 'moderator', true],
      ['super_admin', 'admin', true],
      ['super_admin', 'super_admin', false],
    ])('a %s acting on a %s: %s', (actorRole, targetRole, allowed) => {
      expect(
        ModerationPolicy.canActOn(actor(actorRole), target(targetRole)),
      ).toBe(allowed);
    });

    it.each<[RoleName, RoleName]>([
      ['moderator', 'user'],
      ['admin', 'moderator'],
      ['super_admin', 'admin'],
    ])('should let a %s act on a %s', (actorRole, targetRole) => {
      expect(() =>
        ModerationPolicy.assertCanActOn(actor(actorRole), target(targetRole)),
      ).not.toThrow();
    });

    it.each<[RoleName, RoleName]>([
      ['user', 'user'],
      ['moderator', 'moderator'],
      ['moderator', 'admin'],
      ['admin', 'admin'],
      ['admin', 'super_admin'],
      ['super_admin', 'super_admin'],
    ])(
      'should refuse a %s acting on a %s because of rank',
      (actorRole, targetRole) => {
        expect(() =>
          ModerationPolicy.assertCanActOn(actor(actorRole), target(targetRole)),
        ).toThrow(InsufficientRankException);
      },
    );
  });

  describe('on oneself', () => {
    it.each(ROLES)('should never let a %s act on themselves', (name) => {
      const self = actor(name, 'same-id');

      expect(
        ModerationPolicy.canActOn(self, { userId: 'same-id', role: self.role }),
      ).toBe(false);
    });

    it.each(ROLES)(
      'should refuse a %s acting on themselves with the self exception, not the rank one',
      (name) => {
        const self = actor(name, 'same-id');

        expect(() =>
          ModerationPolicy.assertCanActOn(self, {
            userId: 'same-id',
            role: self.role,
          }),
        ).toThrow(CannotModerateSelfException);
      },
    );
  });

  describe('canActOn and assertCanActOn', () => {
    it.each(
      ROLES.flatMap((a) =>
        ROLES.flatMap((t) => [
          [a, t, 'other-id'],
          [a, t, 'actor-id'],
        ]),
      ) as [RoleName, RoleName, string][],
    )(
      'should always agree (%s on %s, target %s)',
      (actorRole, targetRole, targetId) => {
        const who = actor(actorRole);
        const whom = target(targetRole, targetId);
        const allowed = ModerationPolicy.canActOn(who, whom);

        if (allowed) {
          expect(() =>
            ModerationPolicy.assertCanActOn(who, whom),
          ).not.toThrow();
        } else {
          expect(() => ModerationPolicy.assertCanActOn(who, whom)).toThrow();
        }
      },
    );
  });

  describe('queueAccess (who sees a reported content in their queue)', () => {
    // [actor, author, expected]: strictly lower rank only; a super-admin sees a super-admin's
    // content read-only (nobody outranks them); a peer's or a higher rank's goes up the ladder.
    it.each<[RoleName, RoleName, 'actionable' | 'read_only' | null]>([
      ['user', 'user', null],
      ['moderator', 'user', 'actionable'],
      ['moderator', 'moderator', null],
      ['moderator', 'admin', null],
      ['moderator', 'super_admin', null],
      ['admin', 'user', 'actionable'],
      ['admin', 'moderator', 'actionable'],
      ['admin', 'admin', null],
      ['admin', 'super_admin', null],
      ['super_admin', 'user', 'actionable'],
      ['super_admin', 'moderator', 'actionable'],
      ['super_admin', 'admin', 'actionable'],
      ['super_admin', 'super_admin', 'read_only'],
    ])('%s, content by a %s: %s', (actorRole, authorRole, expected) => {
      expect(
        ModerationPolicy.queueAccess(actor(actorRole), target(authorRole)),
      ).toBe(expected);
    });

    it('should never make one’s own content actionable', () => {
      expect(
        ModerationPolicy.queueAccess(
          actor('moderator', 'me'),
          target('user', 'me'),
        ),
      ).toBeNull();
      expect(
        ModerationPolicy.queueAccess(
          actor('super_admin', 'me'),
          target('super_admin', 'me'),
        ),
      ).toBe('read_only');
    });
  });

  describe('queueScope (the same rule as a filter on the author’s role)', () => {
    it.each<[RoleName, RoleName[], RoleName[]]>([
      ['user', [], []],
      ['moderator', ['user'], []],
      ['admin', ['user', 'moderator'], []],
      ['super_admin', ['user', 'moderator', 'admin'], ['super_admin']],
    ])('%s: actionable %j, read-only %j', (role, actionable, readOnly) => {
      expect(ModerationPolicy.queueScope(actor(role))).toEqual({
        actionableAuthorRoles: actionable,
        readOnlyAuthorRoles: readOnly,
      });
    });

    it.each(ROLES)(
      'should agree with queueAccess for a %s, author by author',
      (actorRole) => {
        const scope = ModerationPolicy.queueScope(actor(actorRole));
        for (const authorRole of ROLES) {
          const access = ModerationPolicy.queueAccess(
            actor(actorRole),
            target(authorRole),
          );
          expect(scope.actionableAuthorRoles.includes(authorRole)).toBe(
            access === 'actionable',
          );
          expect(scope.readOnlyAuthorRoles.includes(authorRole)).toBe(
            access === 'read_only',
          );
        }
      },
    );
  });

  describe('logScope (who reads which log entries)', () => {
    it('should let a moderator read only his own entries', () => {
      expect(ModerationPolicy.logScope(actor('moderator', 'modo'))).toEqual({
        kind: 'own',
        actorId: 'modo',
      });
    });

    it.each<RoleName>(['admin', 'super_admin'])(
      'should let a %s read every entry',
      (role) => {
        expect(ModerationPolicy.logScope(actor(role))).toEqual({ kind: 'all' });
      },
    );

    it('should check one entry with the same rule', () => {
      expect(
        ModerationPolicy.canReadLogEntry(actor('moderator', 'modo'), 'modo'),
      ).toBe(true);
      expect(
        ModerationPolicy.canReadLogEntry(actor('moderator', 'modo'), 'other'),
      ).toBe(false);
      expect(
        ModerationPolicy.canReadLogEntry(actor('admin'), 'github:ahmed'),
      ).toBe(true);
    });
  });

  describe('viewerOf (who sees hidden comments and photos)', () => {
    it('should show an anonymous reader visible content only', () => {
      expect(ModerationPolicy.viewerOf(null, 'comment')).toEqual({
        userId: null,
        seesHidden: false,
      });
    });

    it('should let a plain user see only their own hidden content (by id)', () => {
      expect(ModerationPolicy.viewerOf(actor('user', 'u-1'), 'photo')).toEqual({
        userId: 'u-1',
        seesHidden: false,
      });
    });

    it.each(['moderator', 'admin', 'super_admin'] as const)(
      'should let a %s see every hidden comment and photo',
      (role) => {
        expect(
          ModerationPolicy.viewerOf(actor(role), 'comment').seesHidden,
        ).toBe(true);
        expect(ModerationPolicy.viewerOf(actor(role), 'photo').seesHidden).toBe(
          true,
        );
      },
    );
  });
  describe('canAppoint (who may give a team role to whom)', () => {
    const candidate = (
      name: RoleName,
      isMuted = false,
      userId = 'target-id',
    ) => ({
      ...target(name, userId),
      isMuted,
    });

    // [actor, role given, current role of the person, allowed]
    it.each<[RoleName, AppointableRole, RoleName, boolean]>([
      ['super_admin', 'moderator', 'user', true],
      ['super_admin', 'admin', 'user', true],
      ['super_admin', 'admin', 'moderator', true],
      ['super_admin', 'moderator', 'admin', false],
      ['super_admin', 'admin', 'super_admin', false],
      // Until the capabilities (PR 12), an admin has neither moderators.manage nor admins.manage.
      ['admin', 'moderator', 'user', false],
      ['admin', 'admin', 'user', false],
      ['moderator', 'moderator', 'user', false],
      ['user', 'moderator', 'user', false],
    ])(
      '%s appointing %s someone who is %s: %s',
      (actorRole, role, current, allowed) => {
        expect(
          ModerationPolicy.canAppoint(
            actor(actorRole),
            candidate(current),
            role,
          ),
        ).toBe(allowed);
      },
    );

    it('refuses without the permission for that role', () => {
      expect(() =>
        ModerationPolicy.assertCanAppoint(
          actor('admin'),
          candidate('user'),
          'admin',
        ),
      ).toThrow(InsufficientRankException);
    });

    it('refuses appointing oneself', () => {
      expect(() =>
        ModerationPolicy.assertCanAppoint(
          actor('super_admin'),
          candidate('super_admin', false, 'actor-id'),
          'admin',
        ),
      ).toThrow(CannotModerateSelfException);
    });

    it('refuses turning an admin into a moderator (another team role)', () => {
      expect(() =>
        ModerationPolicy.assertCanAppoint(
          actor('super_admin'),
          candidate('admin'),
          'moderator',
        ),
      ).toThrow(HasAnotherTeamRoleException);
    });

    it.each<AppointableRole>(['moderator', 'admin'])(
      'refuses a person whose voice is cut, as %s (D7)',
      (role) => {
        expect(() =>
          ModerationPolicy.assertCanAppoint(
            actor('super_admin'),
            candidate('user', true),
            role,
          ),
        ).toThrow(CannotAppointMutedPersonException);
      },
    );
  });

  describe('canRemove (who may take a team role back)', () => {
    it.each<[RoleName, RoleName, boolean]>([
      ['super_admin', 'moderator', true],
      ['super_admin', 'admin', true],
      ['super_admin', 'super_admin', false],
      ['super_admin', 'user', false],
      ['admin', 'moderator', false],
      ['moderator', 'moderator', false],
    ])('%s removing a %s: %s', (actorRole, role, allowed) => {
      expect(ModerationPolicy.canRemove(actor(actorRole), target(role))).toBe(
        allowed,
      );
    });

    it('never lets a super-admin remove themselves', () => {
      expect(
        ModerationPolicy.canRemove(
          actor('super_admin'),
          target('super_admin', 'actor-id'),
        ),
      ).toBe(false);
    });
  });

  describe('teamScope (who sees whom in the « Équipe » tab)', () => {
    it('shows the whole team to a super-admin', () => {
      expect(ModerationPolicy.teamScope(actor('super_admin'))).toEqual([
        'moderator',
        'admin',
        'super_admin',
      ]);
    });

    it.each<RoleName>(['user', 'moderator', 'admin'])(
      'shows nobody to a %s without moderators.manage',
      (name) => {
        expect(ModerationPolicy.teamScope(actor(name))).toEqual([]);
        expect(
          ModerationPolicy.canSeeTeamMember(actor(name), 'moderator'),
        ).toBe(false);
      },
    );
  });
  describe('capabilities (who grants, who receives)', () => {
    const managerAdmin = () =>
      ActorVO.create('actor-id', roleOf('admin'), [
        { capability: 'moderators.manage', expiresAt: null },
      ]);

    it('lets a super-admin manage an admin’s capabilities', () => {
      expect(() =>
        ModerationPolicy.assertCanManageCapabilities(
          actor('super_admin'),
          target('admin'),
        ),
      ).not.toThrow();
    });

    it.each<RoleName>(['user', 'moderator', 'admin'])(
      'refuses a %s (no admins.manage, no re-delegation)',
      (name) => {
        expect(() =>
          ModerationPolicy.assertCanManageCapabilities(
            actor(name),
            target('admin', 'other'),
          ),
        ).toThrow(InsufficientRankException);
      },
    );

    it('refuses a super-admin on another super-admin, or on oneself', () => {
      expect(() =>
        ModerationPolicy.assertCanManageCapabilities(
          actor('super_admin'),
          target('super_admin'),
        ),
      ).toThrow(InsufficientRankException);
      expect(() =>
        ModerationPolicy.assertCanManageCapabilities(
          actor('super_admin'),
          target('super_admin', 'actor-id'),
        ),
      ).toThrow(CannotModerateSelfException);
    });

    it.each<RoleName>(['user', 'moderator'])(
      'gives no capability to a %s (D5)',
      (name) => {
        expect(() =>
          ModerationPolicy.assertCanReceiveCapability(
            target(name),
            null,
            new Date(),
          ),
        ).toThrow(CapabilityForAdminsOnlyException);
      },
    );

    it('refuses an end date that is not in the future', () => {
      const now = new Date('2026-12-02T10:00:00Z');

      expect(() =>
        ModerationPolicy.assertCanReceiveCapability(target('admin'), now, now),
      ).toThrow(InvalidCapabilityExpiryException);
      expect(() =>
        ModerationPolicy.assertCanReceiveCapability(
          target('admin'),
          new Date('2026-12-03T10:00:00Z'),
          now,
        ),
      ).not.toThrow();
    });

    it('lets an admin with moderators.manage appoint and remove moderators, and see them only', () => {
      const admin = managerAdmin();

      expect(
        ModerationPolicy.canAppoint(
          admin,
          { ...target('user'), isMuted: false },
          'moderator',
        ),
      ).toBe(true);
      expect(
        ModerationPolicy.canAppoint(
          admin,
          { ...target('user'), isMuted: false },
          'admin',
        ),
      ).toBe(false);
      expect(ModerationPolicy.canRemove(admin, target('moderator'))).toBe(true);
      expect(ModerationPolicy.canRemove(admin, target('admin'))).toBe(false);
      expect(ModerationPolicy.teamScope(admin)).toEqual(['moderator']);
    });
  });
});
