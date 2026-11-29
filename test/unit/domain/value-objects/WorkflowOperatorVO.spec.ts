import { WorkflowOperatorVO } from '../../../../src/domain/value-objects/WorkflowOperator.vo';
import { InvalidWorkflowOperatorException } from '../../../../src/domain/exceptions/InvalidWorkflowOperator.exception';

describe('WorkflowOperatorVO', () => {
  it('should keep the GitHub login and the run id', () => {
    const operator = WorkflowOperatorVO.create('adem02', '46278924800');

    expect(operator.githubLogin).toBe('adem02');
    expect(operator.runId).toBe('46278924800');
  });

  it('should be written github:<login>, as the database requires for a super-admin', () => {
    expect(WorkflowOperatorVO.create('adem02', '1').actor).toBe(
      'github:adem02',
    );
  });

  it.each(['a', 'a-b', 'A1-b2-C3', 'x'.repeat(39)])(
    'should accept the login %s',
    (login) => {
      expect(() => WorkflowOperatorVO.create(login, '1')).not.toThrow();
    },
  );

  it.each([
    '',
    '-adem',
    'adem-',
    'a--b',
    'a b',
    'x'.repeat(40),
    'ahmed@example.com',
    'adem02;rm',
  ])('should refuse the login "%s"', (login) => {
    expect(() => WorkflowOperatorVO.create(login, '1')).toThrow(
      InvalidWorkflowOperatorException,
    );
  });

  it.each(['', 'abc', '1.5', '-1'])(
    'should refuse the run id "%s"',
    (runId) => {
      expect(() => WorkflowOperatorVO.create('adem02', runId)).toThrow(
        InvalidWorkflowOperatorException,
      );
    },
  );
});
