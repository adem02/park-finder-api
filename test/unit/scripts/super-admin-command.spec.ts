import { parseSuperAdminCommand } from '../../../scripts/super-admin/command';
import { InvalidWorkflowOperatorException } from '../../../src/domain/exceptions/InvalidWorkflowOperator.exception';

const ENV = { GITHUB_LOGIN: 'adem02', RUN_ID: '123' };
const ID = '0b6f8f3e-2b7c-4d6f-9e1a-5c4d3b2a1f00';

describe('parseSuperAdminCommand', () => {
  it.each(['grant', 'revoke'] as const)('should read %s', (action) => {
    const command = parseSuperAdminCommand([action, ID], ENV);

    expect(command.action).toBe(action);
    expect(command.targetUserId).toBe(ID);
    expect(command.operator.actor).toBe('github:adem02');
    expect(command.operator.runId).toBe('123');
  });

  it.each([['promote'], ['GRANT'], []])(
    'should refuse the action %p',
    (...argv: string[]) => {
      expect(() => parseSuperAdminCommand([...argv, ID], ENV)).toThrow(
        /grant.*revoke/,
      );
    },
  );

  it.each([
    'ahmed@example.com',
    '',
    'id with spaces',
    "x'; DROP TABLE users; --",
    'a'.repeat(65),
  ])('should refuse the account id "%s"', (id) => {
    expect(() => parseSuperAdminCommand(['grant', id], ENV)).toThrow(
      /never an e-mail/,
    );
  });

  it('should refuse a run without its GitHub login', () => {
    expect(() =>
      parseSuperAdminCommand(['grant', ID], { RUN_ID: '123' }),
    ).toThrow(InvalidWorkflowOperatorException);
  });
});
