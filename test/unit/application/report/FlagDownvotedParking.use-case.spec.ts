import { FlagDownvotedParkingUseCase } from '../../../../src/application/report/FlagDownvotedParking.use-case';
import type {
  ContentReportRepository,
  ParkingRepository,
  VoteRepository,
} from '../../../../src/application/gateway';
import type { TransactionRunner } from '../../../../src/application/gateway/TransactionRunner';

type VoteRow = { voteType: string };

const votes = (up: number, down: number): VoteRow[] => [
  ...Array.from({ length: up }, () => ({ voteType: 'UPVOTE' })),
  ...Array.from({ length: down }, () => ({ voteType: 'DOWNVOTE' })),
];

/** `before` is read before the change, `after` once it is written. */
const setup = (before: VoteRow[], after: VoteRow[]) => {
  const calls: string[] = [];
  const voteRepository = {
    findByParkingId: jest
      .fn()
      .mockImplementationOnce(() => {
        calls.push('score before');
        return Promise.resolve(before);
      })
      .mockImplementationOnce(() => {
        calls.push('score after');
        return Promise.resolve(after);
      }),
  } as unknown as jest.Mocked<VoteRepository>;
  const parkings = {
    lockForUpdate: jest.fn(() => {
      calls.push('lock');
      return Promise.resolve();
    }),
  } as unknown as jest.Mocked<ParkingRepository>;
  const reports: jest.Mocked<ContentReportRepository> = {
    file: jest.fn().mockResolvedValue(true),
    findQueue: jest.fn(),
    countPendingContents: jest.fn(),
    findTargetsOf: jest.fn(),
    dismiss: jest.fn(),
    closePending: jest.fn(),
  };
  const transaction: jest.Mocked<TransactionRunner> = {
    run: jest.fn(async (work: () => Promise<unknown>) => {
      calls.push('begin');
      const result = await work();
      calls.push('commit');
      return result;
    }) as never,
  };
  const change = jest.fn(() => {
    calls.push('change');
    return Promise.resolve();
  });
  return {
    useCase: new FlagDownvotedParkingUseCase(
      voteRepository,
      parkings,
      reports,
      transaction,
    ),
    parkings,
    reports,
    change,
    calls,
  };
};

describe('FlagDownvotedParkingUseCase', () => {
  it('should lock the parking, then read the score, change the vote and read it again, in one transaction', async () => {
    const { useCase, parkings, change, calls } = setup(
      votes(0, 0),
      votes(0, 1),
    );

    await useCase.applyVoteChange('p-1', change);

    expect(parkings.lockForUpdate).toHaveBeenCalledWith('p-1');
    expect(calls).toEqual([
      'begin',
      'lock',
      'score before',
      'change',
      'score after',
      'commit',
    ]);
  });

  it('should file a system report when the change crosses -5', async () => {
    const { useCase, reports, change } = setup(votes(0, 4), votes(0, 5));

    await useCase.applyVoteChange('p-1', change);

    const [report] = reports.file.mock.calls[0];
    expect(report.reporterId).toBe('system-placegratos');
    expect(report.reason).toBe('downvoted');
    expect(report.target).toEqual({ kind: 'parking', parkingId: 'p-1' });
  });

  it('should not report again on later downvotes (no crossing)', async () => {
    const { useCase, reports, change } = setup(votes(0, 5), votes(0, 6));

    await useCase.applyVoteChange('p-1', change);

    expect(reports.file).not.toHaveBeenCalled();
  });

  it('should not report while the score stays above -5', async () => {
    const { useCase, reports, change } = setup(votes(0, 3), votes(0, 4));

    await useCase.applyVoteChange('p-1', change);

    expect(reports.file).not.toHaveBeenCalled();
  });

  it('should let an error from the change through, without reading the score again', async () => {
    const { useCase, reports, change, calls } = setup(votes(0, 4), votes(0, 5));
    change.mockRejectedValueOnce(new Error('Vote not found'));

    await expect(useCase.applyVoteChange('p-1', change)).rejects.toThrow(
      'Vote not found',
    );
    expect(calls).not.toContain('score after');
    expect(reports.file).not.toHaveBeenCalled();
  });
});
