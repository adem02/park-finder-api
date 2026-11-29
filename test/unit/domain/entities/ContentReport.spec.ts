import { ContentReport } from '../../../../src/domain/entities/ContentReport';
import { CannotReportOwnContentException } from '../../../../src/domain/exceptions/CannotReportOwnContent.exception';
import { InvalidContentReportException } from '../../../../src/domain/exceptions/InvalidContentReport.exception';
import {
  CONTENT_ITEM_REPORT_REASONS,
  PARKING_REPORT_REASONS,
} from '../../../../src/domain/constants/content-report.constants';
import type { ContentReportTarget } from '../../../../src/domain/types/content-report.types';

const AT = new Date('2026-11-30T10:00:00.000Z');
const PARKING: ContentReportTarget = { kind: 'parking', parkingId: 'p-1' };
const COMMENT: ContentReportTarget = {
  kind: 'comment',
  parkingId: 'p-1',
  commentId: 'c-1',
};
const PHOTO: ContentReportTarget = {
  kind: 'photo',
  parkingId: 'p-1',
  photoId: 'ph-1',
};

const file = (
  target: ContentReportTarget,
  reason: string,
  overrides: { details?: string; authorId?: string } = {},
) =>
  ContentReport.file({
    id: 'r-1',
    reporterId: 'reporter-1',
    authorId: overrides.authorId ?? 'author-1',
    target,
    reason,
    details: overrides.details,
    at: AT,
  });

describe('ContentReport', () => {
  describe('file', () => {
    it('should record a pending report on a parking', () => {
      const report = file(PARKING, 'paying', { details: 'Horodateur' });

      expect(report.reporterId).toBe('reporter-1');
      expect(report.target).toEqual(PARKING);
      expect(report.reason).toBe('paying');
      expect(report.details).toBe('Horodateur');
      expect(report.status).toBe('pending');
      expect(report.createdAt).toBe(AT);
    });

    it.each(PARKING_REPORT_REASONS.filter((reason) => reason !== 'other'))(
      'should accept the parking reason %s',
      (reason) => {
        expect(file(PARKING, reason).reason).toBe(reason);
      },
    );

    it.each(CONTENT_ITEM_REPORT_REASONS.filter((reason) => reason !== 'other'))(
      'should accept the comment and photo reason %s',
      (reason) => {
        expect(file(COMMENT, reason).reason).toBe(reason);
        expect(file(PHOTO, reason).reason).toBe(reason);
      },
    );

    it.each([
      ['a parking', PARKING, 'spam'],
      ['a comment', COMMENT, 'paying'],
      ['a photo', PHOTO, 'private_access'],
      ['a parking', PARKING, 'downvoted'],
      ['a comment', COMMENT, 'anything'],
    ] as const)(
      'should refuse a reason that does not fit %s (%s)',
      (_label, target, reason) => {
        expect(() => file(target, reason)).toThrow(
          InvalidContentReportException,
        );
      },
    );

    it('should refuse reporting your own content', () => {
      expect(() => file(COMMENT, 'spam', { authorId: 'reporter-1' })).toThrow(
        CannotReportOwnContentException,
      );
    });

    it('should require details for "other"', () => {
      expect(() => file(PARKING, 'other')).toThrow(
        InvalidContentReportException,
      );
      expect(() => file(PARKING, 'other', { details: '   ' })).toThrow(
        InvalidContentReportException,
      );
      expect(file(PARKING, 'other', { details: 'Barrière' }).details).toBe(
        'Barrière',
      );
    });

    it('should trim the details, and store none when empty', () => {
      expect(file(PARKING, 'paying', { details: '  ok  ' }).details).toBe('ok');
      expect(file(PARKING, 'paying', { details: '' }).details).toBeNull();
    });

    it('should accept 300 characters of details and refuse more', () => {
      expect(
        file(PARKING, 'paying', { details: 'a'.repeat(300) }).details,
      ).toHaveLength(300);
      expect(() =>
        file(PARKING, 'paying', { details: 'a'.repeat(301) }),
      ).toThrow(InvalidContentReportException);
    });
  });

  describe('downvotedParking', () => {
    it('should be filed by the PlaceGratos account with the downvoted reason', () => {
      const report = ContentReport.downvotedParking({
        id: 'r-2',
        parkingId: 'p-1',
        at: AT,
      });

      expect(report.reporterId).toBe('system-placegratos');
      expect(report.target).toEqual(PARKING);
      expect(report.reason).toBe('downvoted');
      expect(report.details).toBeNull();
      expect(report.status).toBe('pending');
    });
  });
});
