import { ModerationPolicy } from '../../../../src/domain/policies/ModerationPolicy';
import { ActorVO } from '../../../../src/domain/value-objects/Actor.vo';
import { RoleVO } from '../../../../src/domain/value-objects/Role.vo';
import { RoleName } from '../../../../src/domain/types/role.types';
import { CannotModerateSelfException } from '../../../../src/domain/exceptions/CannotModerateSelf.exception';
import { InsufficientRankException } from '../../../../src/domain/exceptions/InsufficientRank.exception';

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
});
