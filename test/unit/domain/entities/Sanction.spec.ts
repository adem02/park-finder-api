import { Sanction } from '../../../../src/domain/entities/Sanction';
import { InvalidSanctionException } from '../../../../src/domain/exceptions/InvalidSanction.exception';
import { ActorVO } from '../../../../src/domain/value-objects/Actor.vo';
import { RoleVO } from '../../../../src/domain/value-objects/Role.vo';

const AT = new Date('2026-11-30T12:00:00.000Z');
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const later = (ms: number) => new Date(AT.getTime() + ms);
const moderator = ActorVO.create('modo-1', RoleVO.create('moderator'));
const superAdmin = ActorVO.create('sa-1', RoleVO.create('super_admin'));

const muteFor = (
  duration: '24h' | '7d' | '30d' | 'indefinite',
  issuer = moderator,
) =>
  Sanction.mute({
    id: 's-1',
    userId: 'u-1',
    issuer,
    duration,
    reason: 'Insultes répétées',
    at: AT,
  });

describe('Sanction', () => {
  it('should end a mute after its duration, and keep the issuer’s rank at that moment', () => {
    const mute = muteFor('24h');

    expect(mute.endsAt).toEqual(later(24 * HOUR));
    expect(mute.issuedByRole).toBe('moderator');
    expect(mute.issuer().role.name).toBe('moderator');
  });

  it('should give a mute with no end date when indefinite, and a warning no end', () => {
    const warning = Sanction.warning({
      id: 's-2',
      userId: 'u-1',
      issuer: moderator,
      reason: 'Premier rappel',
      at: AT,
    });

    expect(muteFor('indefinite', superAdmin).endsAt).toBeNull();
    expect(warning.endsAt).toBeNull();
  });

  it.each(['', '   ', 'a'.repeat(501)])(
    'should refuse the reason %#',
    (reason) => {
      expect(() =>
        Sanction.warning({
          id: 's',
          userId: 'u',
          issuer: moderator,
          reason,
          at: AT,
        }),
      ).toThrow(InvalidSanctionException);
    },
  );

  it('should refuse a sanction by someone outside the team', () => {
    const user = ActorVO.create('u-2', RoleVO.create(null));

    expect(() =>
      Sanction.warning({
        id: 's',
        userId: 'u',
        issuer: user,
        reason: 'x',
        at: AT,
      }),
    ).toThrow(InvalidSanctionException);
  });

  describe('in force (computed, never stored: rule 7)', () => {
    it('should block until its end, then stop by itself', () => {
      const mute = muteFor('24h');

      expect(mute.isActiveMute(later(23 * HOUR))).toBe(true);
      expect(mute.isActiveMute(later(24 * HOUR))).toBe(false);
    });

    it('should stop blocking once lifted', () => {
      const lifted = Sanction.reconstitute({
        id: 's-1',
        userId: 'u-1',
        type: 'mute',
        reason: 'x',
        startsAt: AT,
        endsAt: later(7 * DAY),
        issuedBy: 'modo-1',
        issuedByRole: 'moderator',
        liftedAt: later(HOUR),
        liftedBy: 'admin-1',
        liftReason: 'recours accepté',
      });

      expect(lifted.isActiveMute(later(2 * HOUR))).toBe(false);
      expect(lifted.isInForce(later(2 * HOUR))).toBe(false);
    });

    it('should never block with a warning', () => {
      const warning = Sanction.warning({
        id: 's',
        userId: 'u',
        issuer: moderator,
        reason: 'x',
        at: AT,
      });

      expect(warning.isActiveMute(AT)).toBe(false);
    });
  });

  describe('shown to the sanctioned person', () => {
    it('should show a warning for 30 days', () => {
      const warning = Sanction.warning({
        id: 's',
        userId: 'u',
        issuer: moderator,
        reason: 'x',
        at: AT,
      });

      expect(warning.isShownToTheirTarget(later(29 * DAY))).toBe(true);
      expect(warning.isShownToTheirTarget(later(30 * DAY))).toBe(false);
    });

    it('should show a mute while it is in force only', () => {
      const mute = muteFor('24h');

      expect(mute.isShownToTheirTarget(later(HOUR))).toBe(true);
      expect(mute.isShownToTheirTarget(later(25 * HOUR))).toBe(false);
    });
  });
});
