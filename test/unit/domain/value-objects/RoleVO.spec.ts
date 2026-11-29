import { RoleVO } from '../../../../src/domain/value-objects/Role.vo';
import {
  PERMISSIONS,
  ROLE_PERMISSIONS,
} from '../../../../src/domain/constants/role.constants';
import { RoleName } from '../../../../src/domain/types/role.types';
import { InvalidRoleException } from '../../../../src/domain/exceptions/InvalidRole.exception';

/** The role as stored: no row in user_roles (null) means a plain user. */
const roleOf = (name: RoleName): RoleVO =>
  RoleVO.create(name === 'user' ? null : name);

describe('RoleVO', () => {
  describe('create', () => {
    it('should give the user role when no role is stored', () => {
      expect(RoleVO.create(null).name).toBe('user');
    });

    it.each(['moderator', 'admin', 'super_admin'] as const)(
      'should accept the stored role %s',
      (stored) => {
        expect(RoleVO.create(stored).name).toBe(stored);
      },
    );

    it('should reject "user" as a stored role (a plain user has no row)', () => {
      expect(() => RoleVO.create('user')).toThrow(InvalidRoleException);
    });

    it.each(['god', '', 'Admin', 'SUPER_ADMIN', ' moderator'])(
      'should reject the unknown stored role "%s"',
      (stored) => {
        expect(() => RoleVO.create(stored)).toThrow(InvalidRoleException);
      },
    );
  });

  describe('has', () => {
    it.each(PERMISSIONS)('should not give a plain user %s', (permission) => {
      expect(roleOf('user').has(permission)).toBe(false);
    });

    it('should let a moderator hide a comment', () => {
      expect(roleOf('moderator').has('comment.hide')).toBe(true);
    });

    it('should not let a moderator manage moderators', () => {
      expect(roleOf('moderator').has('moderators.manage')).toBe(false);
    });

    it.each(ROLE_PERMISSIONS.moderator)(
      'should give an admin the moderator permission %s',
      (permission) => {
        expect(roleOf('admin').has(permission)).toBe(true);
      },
    );

    it('should not let an admin manage moderators without the capability (phase 3)', () => {
      expect(roleOf('admin').has('moderators.manage')).toBe(false);
    });

    it.each(PERMISSIONS)('should give a super-admin %s', (permission) => {
      expect(roleOf('super_admin').has(permission)).toBe(true);
    });
  });

  describe('permissions', () => {
    it.each(['user', 'moderator', 'admin', 'super_admin'] as const)(
      'should list exactly the permissions of a %s',
      (name) => {
        expect(roleOf(name).permissions()).toEqual(ROLE_PERMISSIONS[name]);
      },
    );
  });

  describe('isTeamMember and badge', () => {
    it('should not make a plain user a team member, nor give a role badge', () => {
      expect(roleOf('user').isTeamMember()).toBe(false);
      expect(roleOf('user').badge()).toBeNull();
    });

    it.each(['moderator', 'admin', 'super_admin'] as const)(
      'should give a %s the Gardien badge',
      (name) => {
        expect(roleOf(name).isTeamMember()).toBe(true);
        expect(roleOf(name).badge()?.name).toBe('Gardien');
      },
    );
  });

  describe('outranks', () => {
    // Strict hierarchy: user < moderator < admin < super_admin. Equal rank never outranks.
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
    ])('%s outranks %s: %s', (actor, target, expected) => {
      expect(roleOf(actor).outranks(roleOf(target))).toBe(expected);
    });
  });
});
