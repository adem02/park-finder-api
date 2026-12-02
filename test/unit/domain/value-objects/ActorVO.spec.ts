import { ActorVO } from '../../../../src/domain/value-objects/Actor.vo';
import { RoleVO } from '../../../../src/domain/value-objects/Role.vo';
import { PERMISSIONS } from '../../../../src/domain/constants/role.constants';

describe('ActorVO', () => {
  describe('create', () => {
    it('should keep who acts and with which role', () => {
      const role = RoleVO.create('moderator');
      const actor = ActorVO.create('user-1', role);

      expect(actor.userId).toBe('user-1');
      expect(actor.role).toBe(role);
    });
  });

  describe('permissions', () => {
    it('should list the permissions of its role', () => {
      const role = RoleVO.create('admin');
      const actor = ActorVO.create('user-1', role);

      expect(actor.permissions()).toEqual(role.permissions());
    });
  });

  describe('can', () => {
    it('should let a moderator hide a comment', () => {
      const actor = ActorVO.create('user-1', RoleVO.create('moderator'));

      expect(actor.can('comment.hide')).toBe(true);
    });

    it('should not let a moderator manage moderators', () => {
      const actor = ActorVO.create('user-1', RoleVO.create('moderator'));

      expect(actor.can('moderators.manage')).toBe(false);
    });

    it.each(PERMISSIONS)('should not give a plain user %s', (permission) => {
      const actor = ActorVO.create('user-1', RoleVO.create(null));

      expect(actor.can(permission)).toBe(false);
    });
  });
  describe('capabilities (D1, D5)', () => {
    const grant = { capability: 'moderators.manage' as const, expiresAt: null };

    it('should add a capability to an admin, on top of the admin base', () => {
      const actor = ActorVO.create('user-1', RoleVO.create('admin'), [grant]);

      expect(actor.can('moderators.manage')).toBe(true);
      expect(actor.can('comment.hide')).toBe(true);
      expect(actor.can('admins.manage')).toBe(false);
      expect(actor.capabilities).toEqual([grant]);
    });

    it.each([null, 'moderator'])(
      'should ignore capabilities given to a %s',
      (role) => {
        const actor = ActorVO.create('user-1', RoleVO.create(role), [grant]);

        expect(actor.can('moderators.manage')).toBe(false);
        expect(actor.capabilities).toEqual([]);
      },
    );

    it('should not list a permission twice for a super-admin', () => {
      const actor = ActorVO.create('user-1', RoleVO.create('super_admin'));

      expect(new Set(actor.permissions()).size).toBe(
        actor.permissions().length,
      );
      expect(actor.can('sanctions.long')).toBe(true);
    });
  });
});
