import { ModerationEntry } from '../../../../src/domain/entities/ModerationEntry';
import { InvalidModerationReasonException } from '../../../../src/domain/exceptions/InvalidModerationReason.exception';
import { ActorVO } from '../../../../src/domain/value-objects/Actor.vo';
import { RoleVO } from '../../../../src/domain/value-objects/Role.vo';

const AT = new Date('2026-11-30T10:00:00.000Z');
const superAdmin = ActorVO.create('admin-1', RoleVO.create('super_admin'));

const appointed = (reason?: string) =>
  ModerationEntry.moderatorAppointed({
    id: 'entry-1',
    actor: superAdmin,
    targetUserId: 'user-2',
    reason,
    at: AT,
  });

describe('ModerationEntry', () => {
  it('should record who appointed whom, with which role, and when', () => {
    const entry = appointed('Knows Reims well');

    expect(entry.id).toBe('entry-1');
    expect(entry.actor).toBe('admin-1');
    expect(entry.actorRole).toBe('super_admin');
    expect(entry.action).toBe('moderator.appointed');
    expect(entry.targetType).toBe('user');
    expect(entry.targetId).toBe('user-2');
    expect(entry.reason).toBe('Knows Reims well');
    expect(entry.createdAt).toBe(AT);
  });

  it('should record a removal', () => {
    const entry = ModerationEntry.moderatorRemoved({
      id: 'entry-2',
      actor: superAdmin,
      targetUserId: 'user-2',
      at: AT,
    });

    expect(entry.action).toBe('moderator.removed');
  });

  it('should keep the role the actor had at the time (a snapshot)', () => {
    expect(appointed().actorRole).toBe('super_admin');
  });

  it('should trim the reason', () => {
    expect(appointed('  spaced out  ').reason).toBe('spaced out');
  });

  it.each([undefined, '', '   '])('should store no reason for %p', (reason) => {
    expect(appointed(reason).reason).toBeNull();
  });

  it('should accept a 500 character reason', () => {
    expect(appointed('a'.repeat(500)).reason).toHaveLength(500);
  });

  it('should refuse a reason longer than 500 characters', () => {
    expect(() => appointed('a'.repeat(501))).toThrow(
      InvalidModerationReasonException,
    );
  });
});
