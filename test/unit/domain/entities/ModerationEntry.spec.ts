import { ModerationEntry } from '../../../../src/domain/entities/ModerationEntry';
import { InvalidModerationReasonException } from '../../../../src/domain/exceptions/InvalidModerationReason.exception';
import { ActorVO } from '../../../../src/domain/value-objects/Actor.vo';
import { RoleVO } from '../../../../src/domain/value-objects/Role.vo';
import { WorkflowOperatorVO } from '../../../../src/domain/value-objects/WorkflowOperator.vo';
import { ModerationDecisionVO } from '../../../../src/domain/value-objects/ModerationDecision.vo';
import { Sanction } from '../../../../src/domain/entities/Sanction';

const AT = new Date('2026-11-30T10:00:00.000Z');
const superAdmin = ActorVO.create('admin-1', RoleVO.create('super_admin'));

const appointed = (reason?: string) =>
  ModerationEntry.appointed({
    id: 'entry-1',
    role: 'moderator',
    previousRole: 'user',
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

  it('should keep no metadata when the person was a plain user', () => {
    expect(appointed().metadata).toBeNull();
  });

  it('should record a promotion to admin with the role the person had before', () => {
    const entry = ModerationEntry.appointed({
      id: 'entry-3',
      actor: superAdmin,
      targetUserId: 'user-2',
      role: 'admin',
      previousRole: 'moderator',
      at: AT,
    });

    expect(entry.action).toBe('admin.appointed');
    expect(entry.metadata).toEqual({ previousRole: 'moderator' });
  });

  it.each([
    ['moderator', 'moderator.removed'],
    ['admin', 'admin.removed'],
  ] as const)('should record the removal of a %s', (role, action) => {
    const entry = ModerationEntry.removed({
      id: 'entry-2',
      actor: superAdmin,
      targetUserId: 'user-2',
      role,
      at: AT,
    });

    expect(entry.action).toBe(action);
    expect(entry.metadata).toBeNull();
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

  describe('by the super-admin workflow', () => {
    const operator = WorkflowOperatorVO.create('adem02', '123');

    it('should log a grant with the operator, the run and the previous role', () => {
      const entry = ModerationEntry.superAdminGranted({
        id: 'entry-3',
        operator,
        targetUserId: 'user-2',
        previousRole: 'moderator',
        at: AT,
      });

      expect(entry.actor).toBe('github:adem02');
      expect(entry.actorRole).toBe('workflow');
      expect(entry.action).toBe('super_admin.granted');
      expect(entry.targetId).toBe('user-2');
      expect(entry.reason).toBeNull();
      expect(entry.metadata).toEqual({
        runId: '123',
        previousRole: 'moderator',
      });
    });

    it('should log a revocation with the run', () => {
      const entry = ModerationEntry.superAdminRevoked({
        id: 'entry-4',
        operator,
        targetUserId: 'user-2',
        at: AT,
      });

      expect(entry.action).toBe('super_admin.revoked');
      expect(entry.metadata).toEqual({ runId: '123' });
    });
  });

  it('should keep no metadata for a team action', () => {
    expect(appointed().metadata).toBeNull();
  });

  describe('reportsDismissed', () => {
    const moderator = ActorVO.create('modo-1', RoleVO.create('moderator'));

    it.each([
      [{ kind: 'parking', parkingId: 'p1' }, 'parking', 'p1'],
      [{ kind: 'comment', parkingId: 'p1', commentId: 'c1' }, 'comment', 'c1'],
      [{ kind: 'photo', parkingId: 'p1', photoId: 'ph1' }, 'photo', 'ph1'],
    ] as const)(
      'should be about the content (%o), never a copy of it',
      (target, targetType, targetId) => {
        const entry = ModerationEntry.reportsDismissed({
          id: 'entry-1',
          actor: moderator,
          target,
          reportIds: ['r1', 'r2'],
          reason: '  Rien d’anormal  ',
          at: AT,
        });

        expect(entry).toMatchObject({
          actor: 'modo-1',
          actorRole: 'moderator',
          action: 'reports.dismissed',
          targetType,
          targetId,
          reason: 'Rien d’anormal',
          metadata: { parkingId: 'p1', reportIds: 'r1,r2', count: '2' },
        });
      },
    );

    it('should keep no reason when none is given', () => {
      const entry = ModerationEntry.reportsDismissed({
        id: 'entry-1',
        actor: moderator,
        target: { kind: 'parking', parkingId: 'p1' },
        reportIds: ['r1'],
        at: AT,
      });

      expect(entry.reason).toBeNull();
    });
  });

  describe('contentModerated and moderationUndone', () => {
    const moderator = ActorVO.create('modo-1', RoleVO.create('moderator'));
    const admin = ActorVO.create('admin-1', RoleVO.create('admin'));
    const decision = ModerationDecisionVO.forContentItem({
      actor: moderator,
      reason: 'spam',
      note: 'Pub pour un garage',
      at: AT,
    });

    it('should log a hidden comment with the reason code, the note and the reports closed', () => {
      const entry = ModerationEntry.contentModerated({
        id: 'e-1',
        actor: moderator,
        target: { kind: 'comment', parkingId: 'p1', commentId: 'c1' },
        decision,
        closedReports: 2,
      });

      expect(entry).toMatchObject({
        actor: 'modo-1',
        actorRole: 'moderator',
        action: 'comment.hidden',
        targetType: 'comment',
        targetId: 'c1',
        reason: 'Pub pour un garage',
        createdAt: AT,
        metadata: { parkingId: 'p1', reasonCode: 'spam', closedReports: '2' },
      });
    });

    it('should log a parking marked and unmarked "à vérifier"', () => {
      const flag = ModerationDecisionVO.forKind('parking', {
        actor: moderator,
        reason: 'paying',
        note: 'Panneau payant',
        at: AT,
      });
      const target = { kind: 'parking', parkingId: 'p1' } as const;

      const flagged = ModerationEntry.contentModerated({
        id: 'e-3',
        actor: moderator,
        target,
        decision: flag,
        closedReports: 0,
      });
      const unflagged = ModerationEntry.moderationUndone({
        id: 'e-4',
        actor: admin,
        target,
        undone: flag,
        at: AT,
      });

      expect(flagged).toMatchObject({
        action: 'parking.flagged',
        targetType: 'parking',
        targetId: 'p1',
        reason: 'Panneau payant',
        metadata: { parkingId: 'p1', reasonCode: 'paying', closedReports: '0' },
      });
      expect(unflagged).toMatchObject({
        action: 'parking.unflagged',
        metadata: { parkingId: 'p1', decidedBy: 'modo-1' },
      });
    });

    it('should log a restored photo with who had hidden it', () => {
      const entry = ModerationEntry.moderationUndone({
        id: 'e-2',
        actor: admin,
        target: { kind: 'photo', parkingId: 'p1', photoId: 'ph1' },
        undone: decision,
        reason: 'Après vérification',
        at: AT,
      });

      expect(entry).toMatchObject({
        actor: 'admin-1',
        action: 'photo.restored',
        targetType: 'photo',
        targetId: 'ph1',
        reason: 'Après vérification',
        metadata: { parkingId: 'p1', decidedBy: 'modo-1' },
      });
    });
  });

  describe('sanctionIssued and sanctionLifted', () => {
    const moderator = ActorVO.create('modo-1', RoleVO.create('moderator'));
    const admin = ActorVO.create('admin-1', RoleVO.create('admin'));
    const mute = Sanction.mute({
      id: 's-1',
      userId: 'u-1',
      issuer: moderator,
      duration: '24h',
      reason: 'Insultes',
      at: AT,
    });

    it('should log a mute about the person, with the reason and its end', () => {
      expect(
        ModerationEntry.sanctionIssued({
          id: 'e-1',
          actor: moderator,
          sanction: mute,
        }),
      ).toMatchObject({
        action: 'user.muted',
        targetType: 'user',
        targetId: 'u-1',
        reason: 'Insultes',
        metadata: { sanctionId: 's-1', endsAt: '2026-12-01T10:00:00.000Z' },
      });
    });

    it('should log a warning with no end', () => {
      const warning = Sanction.warning({
        id: 's-2',
        userId: 'u-1',
        issuer: moderator,
        reason: 'Rappel',
        at: AT,
      });

      expect(
        ModerationEntry.sanctionIssued({
          id: 'e-2',
          actor: moderator,
          sanction: warning,
        }),
      ).toMatchObject({ action: 'user.warned', metadata: { endsAt: 'none' } });
    });

    it('should log a lifting with who had issued the sanction', () => {
      expect(
        ModerationEntry.sanctionLifted({
          id: 'e-3',
          actor: admin,
          sanction: mute,
          reason: 'recours accepté',
          at: AT,
        }),
      ).toMatchObject({
        action: 'sanction.lifted',
        targetId: 'u-1',
        reason: 'recours accepté',
        metadata: { sanctionId: 's-1', issuedBy: 'modo-1' },
      });
    });
  });
});
