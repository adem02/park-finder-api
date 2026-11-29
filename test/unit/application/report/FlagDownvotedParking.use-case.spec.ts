import { FlagDownvotedParkingUseCase } from '../../../../src/application/report/FlagDownvotedParking.use-case';
import type {
  ContentReportRepository,
  VoteRepository,
} from '../../../../src/application/gateway';
import { ParkingScoreVO } from '../../../../src/domain/value-objects/ParkingScore.vo';

const votes = (up: number, down: number) => [
  ...Array.from({ length: up }, () => ({ voteType: 'UPVOTE' })),
  ...Array.from({ length: down }, () => ({ voteType: 'DOWNVOTE' })),
];

const setup = (votesAfter: { voteType: string }[]) => {
  const voteRepository = {
    findByParkingId: jest.fn().mockResolvedValue(votesAfter),
  } as unknown as jest.Mocked<VoteRepository>;
  const reports: jest.Mocked<ContentReportRepository> = {
    file: jest.fn().mockResolvedValue(true),
  };
  return {
    useCase: new FlagDownvotedParkingUseCase(voteRepository, reports),
    reports,
  };
};

describe('FlagDownvotedParkingUseCase', () => {
  it('should read the current score from the votes', async () => {
    const { useCase } = setup(votes(2, 7));

    expect((await useCase.scoreOf('p-1')).netScore).toBe(-5);
  });

  it('should file a system report when the change crosses -5', async () => {
    const { useCase, reports } = setup(votes(0, 5));

    await useCase.afterVoteChange('p-1', ParkingScoreVO.create(0, 4));

    const [report] = reports.file.mock.calls[0];
    expect(report.reporterId).toBe('system-placegratos');
    expect(report.reason).toBe('downvoted');
    expect(report.target).toEqual({ kind: 'parking', parkingId: 'p-1' });
  });

  it('should not report again on later downvotes (no crossing)', async () => {
    const { useCase, reports } = setup(votes(0, 6));

    await useCase.afterVoteChange('p-1', ParkingScoreVO.create(0, 5));

    expect(reports.file).not.toHaveBeenCalled();
  });

  it('should not report while the score stays above -5', async () => {
    const { useCase, reports } = setup(votes(0, 4));

    await useCase.afterVoteChange('p-1', ParkingScoreVO.create(0, 3));

    expect(reports.file).not.toHaveBeenCalled();
  });
});
