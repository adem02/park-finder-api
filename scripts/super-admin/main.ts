import { DrizzleService } from '../../src/infrastructure/orm/drizzle/Drizzle.service';
import { DrizzleTransactionRunner } from '../../src/infrastructure/orm/drizzle/DrizzleTransactionRunner';
import { DrizzleModerationLog } from '../../src/infrastructure/orm/repositories/DrizzleModerationLog.repository';
import { DrizzleUserRepository } from '../../src/infrastructure/orm/repositories/DrizzleUser.repository';
import { DrizzleUserRoleRepository } from '../../src/infrastructure/orm/repositories/DrizzleUserRole.repository';
import { GrantSuperAdminUseCase } from '../../src/application/moderation/GrantSuperAdmin.use-case';
import { RevokeSuperAdminUseCase } from '../../src/application/moderation/RevokeSuperAdmin.use-case';
import { DomainException } from '../../src/domain/exceptions/Domain.exception';
import { parseSuperAdminCommand } from './command';

/**
 * Grants or revokes super-admin. Run by the GitHub workflow "Super-admin" only (environment
 * `super-admin`, approval required). Composition root: wires the repositories by hand and calls
 * the use cases. GitHub Actions logs are public: prints the outcome only, no personal data.
 *
 * Usage (workflow): GITHUB_LOGIN=… RUN_ID=… yarn super-admin <grant|revoke> <account id>
 */
const MESSAGES = {
  granted: 'Super-admin accordé.',
  already_super_admin: 'Ce compte est déjà super-admin : rien n’a changé.',
  revoked: 'Super-admin retiré : le compte redevient un utilisateur.',
  not_super_admin: 'Ce compte n’est pas super-admin : rien n’a changé.',
} as const;

async function main(): Promise<void> {
  const command = parseSuperAdminCommand(process.argv.slice(2), process.env);

  const drizzle = new DrizzleService();
  const dependencies = [
    new DrizzleUserRepository(drizzle),
    new DrizzleUserRoleRepository(drizzle),
    new DrizzleModerationLog(drizzle),
    new DrizzleTransactionRunner(drizzle),
  ] as const;

  try {
    const outcome =
      command.action === 'grant'
        ? await new GrantSuperAdminUseCase(...dependencies).execute(command)
        : await new RevokeSuperAdminUseCase(...dependencies).execute(command);
    console.log(`${MESSAGES[outcome]} (compte ${command.targetUserId})`);
  } finally {
    await drizzle.onModuleDestroy();
  }
}

main().catch((error: unknown) => {
  // A refusal (unknown account, last super-admin, bad input) is a failed run, with its reason.
  const reason =
    error instanceof DomainException || error instanceof Error
      ? error.message
      : String(error);
  console.error(`Refusé : ${reason}`);
  process.exit(1);
});
