import { ModerationPolicy } from '../../../../src/domain/policies/ModerationPolicy';
import { ActorVO } from '../../../../src/domain/value-objects/Actor.vo';
import { RoleVO } from '../../../../src/domain/value-objects/Role.vo';
import { RoleName } from '../../../../src/domain/types/role.types';
import { MuteDuration } from '../../../../src/domain/types/sanction.types';
import { MuteDurationNotAllowedException } from '../../../../src/domain/exceptions/MuteDurationNotAllowed.exception';
import { CannotUndoDecisionException } from '../../../../src/domain/exceptions/CannotUndoDecision.exception';

const roleOf = (name: RoleName): RoleVO =>
  RoleVO.create(name === 'user' ? null : name);

const actor = (name: RoleName, userId = 'actor-id'): ActorVO =>
  ActorVO.create(userId, roleOf(name));

const author = (name: RoleName, userId = 'author-id') => ({
  userId,
  role: roleOf(name),
});

describe('ModerationPolicy: mute duration', () => {
  // Cap per role: moderator 7 days, admin 30 days, super-admin none. Indefinite needs no cap.
  it.each<[RoleName, MuteDuration, boolean]>([
    ['user', '24h', false],
    ['user', 'indefinite', false],
    ['moderator', '24h', true],
    ['moderator', '7d', true],
    ['moderator', '30d', false],
    ['moderator', 'indefinite', false],
    ['admin', '24h', true],
    ['admin', '7d', true],
    ['admin', '30d', true],
    ['admin', 'indefinite', false],
    ['super_admin', '24h', true],
    ['super_admin', '7d', true],
    ['super_admin', '30d', true],
    ['super_admin', 'indefinite', true],
  ])('a %s muting for %s: %s', (role, duration, allowed) => {
    expect(ModerationPolicy.canMuteFor(actor(role), duration)).toBe(allowed);
  });

  it('should refuse a too long mute with a dedicated exception', () => {
    expect(() =>
      ModerationPolicy.assertCanMuteFor(actor('moderator'), '30d'),
    ).toThrow(MuteDurationNotAllowedException);
  });

  it('should let an admin mute for 30 days', () => {
    expect(() =>
      ModerationPolicy.assertCanMuteFor(actor('admin'), '30d'),
    ).not.toThrow();
  });

  it('should let an admin with sanctions.long mute with no end (decisions.md, PR 12)', () => {
    const longAdmin = ActorVO.create('actor-id', roleOf('admin'), [
      { capability: 'sanctions.long', expiresAt: null },
    ]);

    expect(ModerationPolicy.canMuteFor(longAdmin, 'indefinite')).toBe(true);
  });
});

describe('ModerationPolicy: undoing a decision (restore, lift)', () => {
  it.each<RoleName>(['moderator', 'admin', 'super_admin'])(
    'should let a %s undo their own decision',
    (role) => {
      expect(
        ModerationPolicy.canUndo(
          actor(role, 'same-id'),
          author(role, 'same-id'),
        ),
      ).toBe(true);
    },
  );

  // Someone else's decision: only from a strictly higher rank than its author.
  it.each<[RoleName, RoleName, boolean]>([
    ['moderator', 'moderator', false],
    ['moderator', 'admin', false],
    ['moderator', 'super_admin', false],
    ['admin', 'moderator', true],
    ['admin', 'admin', false],
    ['admin', 'super_admin', false],
    ['super_admin', 'moderator', true],
    ['super_admin', 'admin', true],
    ['super_admin', 'super_admin', false],
  ])("a %s undoing a %s's decision: %s", (actorRole, authorRole, allowed) => {
    expect(ModerationPolicy.canUndo(actor(actorRole), author(authorRole))).toBe(
      allowed,
    );
  });

  it("should refuse a moderator undoing a colleague's decision with a dedicated exception", () => {
    expect(() =>
      ModerationPolicy.assertCanUndo(actor('moderator'), author('moderator')),
    ).toThrow(CannotUndoDecisionException);
  });

  it("should let an admin undo a moderator's decision", () => {
    expect(() =>
      ModerationPolicy.assertCanUndo(actor('admin'), author('moderator')),
    ).not.toThrow();
  });
});
