import { ModerationDecisionVO } from '../../../../src/domain/value-objects/ModerationDecision.vo';
import { InvalidModerationDecisionException } from '../../../../src/domain/exceptions/InvalidModerationDecision.exception';
import { ActorVO } from '../../../../src/domain/value-objects/Actor.vo';
import { RoleVO } from '../../../../src/domain/value-objects/Role.vo';

const AT = new Date('2026-11-30T12:00:00.000Z');
const moderator = ActorVO.create('modo-1', RoleVO.create('moderator'));

describe('ModerationDecisionVO', () => {
  describe('forContentItem', () => {
    it('should keep who decided, their rank at that moment, when and why', () => {
      const decision = ModerationDecisionVO.forContentItem({
        actor: moderator,
        reason: 'personal_data',
        note: '  On lit une plaque  ',
        at: AT,
      });

      expect(decision).toMatchObject({
        decidedBy: 'modo-1',
        decidedByRole: 'moderator',
        decidedAt: AT,
        reason: 'personal_data',
        note: 'On lit une plaque',
      });
    });

    it('should keep no note when nothing is written', () => {
      const decision = ModerationDecisionVO.forContentItem({
        actor: moderator,
        reason: 'spam',
        note: '   ',
        at: AT,
      });

      expect(decision.note).toBeNull();
    });

    it.each(['paying', 'downvoted', 'nonsense'])(
      'should refuse the reason "%s" (not a comment or photo reason)',
      (reason) => {
        expect(() =>
          ModerationDecisionVO.forContentItem({
            actor: moderator,
            reason,
            at: AT,
          }),
        ).toThrow(InvalidModerationDecisionException);
      },
    );

    it('should require a note with "other"', () => {
      expect(() =>
        ModerationDecisionVO.forContentItem({
          actor: moderator,
          reason: 'other',
          note: ' ',
          at: AT,
        }),
      ).toThrow(InvalidModerationDecisionException);
    });

    it('should accept 500 characters of note, not 501', () => {
      const decide = (note: string) =>
        ModerationDecisionVO.forContentItem({
          actor: moderator,
          reason: 'other',
          note,
          at: AT,
        });

      expect(decide('a'.repeat(500)).note).toHaveLength(500);
      expect(() => decide('a'.repeat(501))).toThrow(
        InvalidModerationDecisionException,
      );
    });

    it('should refuse a decision by someone outside the team', () => {
      const user = ActorVO.create('u-1', RoleVO.create(null));

      expect(() =>
        ModerationDecisionVO.forContentItem({
          actor: user,
          reason: 'spam',
          at: AT,
        }),
      ).toThrow(InvalidModerationDecisionException);
    });
  });

  describe('forKind', () => {
    it('should take the parking reasons for a parking ("à vérifier")', () => {
      const decision = ModerationDecisionVO.forKind('parking', {
        actor: moderator,
        reason: 'paying',
        note: 'Panneau payant posé',
        at: AT,
      });

      expect(decision).toMatchObject({
        reason: 'paying',
        note: 'Panneau payant posé',
      });
    });

    it.each<['parking' | 'comment' | 'photo', string]>([
      ['parking', 'spam'],
      ['parking', 'downvoted'],
      ['comment', 'paying'],
      ['photo', 'dangerous'],
    ])('should refuse for a %s the reason "%s"', (kind, reason) => {
      expect(() =>
        ModerationDecisionVO.forKind(kind, {
          actor: moderator,
          reason,
          at: AT,
        }),
      ).toThrow(InvalidModerationDecisionException);
    });
  });

  it('should name its author with the rank they had when deciding (rule 10)', () => {
    const decision = ModerationDecisionVO.reconstitute({
      decidedBy: 'modo-1',
      decidedByRole: 'moderator',
      decidedAt: AT,
      reason: 'spam',
      note: null,
    });

    const author = decision.author();

    expect(author.userId).toBe('modo-1');
    expect(author.role.name).toBe('moderator');
  });
});
