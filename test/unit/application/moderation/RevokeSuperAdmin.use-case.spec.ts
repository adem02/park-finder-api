import { RevokeSuperAdminUseCase } from '../../../../src/application/moderation/RevokeSuperAdmin.use-case';
import { LastSuperAdminException } from '../../../../src/domain/exceptions/LastSuperAdmin.exception';
import { ResourceNotFoundException } from '../../../../src/domain/exceptions/ResourceNotFound.exception';
import { WorkflowOperatorVO } from '../../../../src/domain/value-objects/WorkflowOperator.vo';
import { makeDependencies } from './support';

const operator = WorkflowOperatorVO.create('adem02', '123');

const setup = (options: Parameters<typeof makeDependencies>[0] = {}) => {
  const deps = makeDependencies({ targetRole: 'super_admin', ...options });
  const useCase = new RevokeSuperAdminUseCase(
    deps.users,
    deps.roles,
    deps.log,
    deps.transaction,
  );
  return { ...deps, useCase };
};

describe('RevokeSuperAdminUseCase', () => {
  it('should revoke super-admin and log it when another super-admin remains', async () => {
    const { useCase, roles, log, transaction } = setup({ superAdminCount: 2 });

    const outcome = await useCase.execute({
      operator,
      targetUserId: 'target-1',
    });

    expect(outcome).toBe('revoked');
    expect(transaction.run).toHaveBeenCalledTimes(1);
    expect(roles.revoke).toHaveBeenCalledWith('target-1', 'super_admin');
    const [entry] = log.append.mock.calls[0];
    expect(entry.action).toBe('super_admin.revoked');
    expect(entry.actor).toBe('github:adem02');
  });

  it('should refuse to revoke the last super-admin', async () => {
    const { useCase, roles, log } = setup({ superAdminCount: 1 });

    await expect(
      useCase.execute({ operator, targetUserId: 'target-1' }),
    ).rejects.toThrow(LastSuperAdminException);
    expect(roles.revoke).not.toHaveBeenCalled();
    expect(log.append).not.toHaveBeenCalled();
  });

  it.each(['moderator', 'admin', null])(
    'should change nothing for someone who is not super-admin (%s)',
    async (role) => {
      const { useCase, roles, log } = setup({ targetRole: role });

      expect(
        await useCase.execute({ operator, targetUserId: 'target-1' }),
      ).toBe('not_super_admin');
      expect(roles.revoke).not.toHaveBeenCalled();
      expect(log.append).not.toHaveBeenCalled();
    },
  );

  it('should log nothing when the write changed nothing', async () => {
    const { useCase, log } = setup({ writeSucceeds: false });

    expect(await useCase.execute({ operator, targetUserId: 'target-1' })).toBe(
      'not_super_admin',
    );
    expect(log.append).not.toHaveBeenCalled();
  });

  it('should answer not found for an unknown user', async () => {
    const { useCase } = setup({ target: null });

    await expect(
      useCase.execute({ operator, targetUserId: 'nobody' }),
    ).rejects.toThrow(ResourceNotFoundException);
  });
});
