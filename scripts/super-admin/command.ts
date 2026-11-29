import { WorkflowOperatorVO } from '../../src/domain/value-objects/WorkflowOperator.vo';

/** An account id (UUID, or the like): letters, digits and hyphens. Never an e-mail. */
const ACCOUNT_ID = /^[A-Za-z0-9-]{1,64}$/;

export interface SuperAdminCommand {
  action: 'grant' | 'revoke';
  targetUserId: string;
  operator: WorkflowOperatorVO;
}

/**
 * Reads `yarn super-admin <grant|revoke> <account id>` and the workflow's GITHUB_LOGIN / RUN_ID.
 * Refuses anything else, so a wrong input (an e-mail, a typo) never reaches the database.
 */
export function parseSuperAdminCommand(
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): SuperAdminCommand {
  const [action, targetUserId] = argv;
  if (action !== 'grant' && action !== 'revoke') {
    throw new Error('Action must be "grant" or "revoke".');
  }
  if (!targetUserId || !ACCOUNT_ID.test(targetUserId)) {
    throw new Error(
      'Give the account id (letters, digits, hyphens), never an e-mail.',
    );
  }

  return {
    action,
    targetUserId,
    operator: WorkflowOperatorVO.create(
      env.GITHUB_LOGIN ?? '',
      env.RUN_ID ?? '',
    ),
  };
}
