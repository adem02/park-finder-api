import { InvalidWorkflowOperatorException } from '../exceptions/InvalidWorkflowOperator.exception';

/** GitHub logins: letters, digits and single hyphens, at most 39 characters. */
const GITHUB_LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const RUN_ID = /^\d{1,20}$/;

/**
 * Who ran the GitHub workflow that manages super-admins, and which run it was. The only way to
 * become super-admin: the database accepts it because `grantedBy` starts with `github:`.
 */
export class WorkflowOperatorVO {
  private constructor(
    readonly githubLogin: string,
    readonly runId: string,
  ) {}

  static create(githubLogin: string, runId: string): WorkflowOperatorVO {
    if (!GITHUB_LOGIN.test(githubLogin)) {
      throw new InvalidWorkflowOperatorException('Invalid GitHub login.');
    }
    if (!RUN_ID.test(runId)) {
      throw new InvalidWorkflowOperatorException('Invalid workflow run id.');
    }

    return new WorkflowOperatorVO(githubLogin, runId);
  }

  /** As written in `user_roles.grantedBy` and in the audit log. */
  get actor(): string {
    return `github:${this.githubLogin}`;
  }
}
