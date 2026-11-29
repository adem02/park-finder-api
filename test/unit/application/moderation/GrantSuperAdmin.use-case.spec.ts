import { GrantSuperAdminUseCase } from '../../../../src/application/moderation/GrantSuperAdmin.use-case';
import { ResourceNotFoundException } from '../../../../src/domain/exceptions/ResourceNotFound.exception';
import { WorkflowOperatorVO } from '../../../../src/domain/value-objects/WorkflowOperator.vo';
import { makeDependencies, makeUser } from './support';

const operator = WorkflowOperatorVO.create('adem02', '123');

const setup = (options: Parameters<typeof makeDependencies>[0] = {}) => {
  const deps = makeDependencies(options);
  const useCase = new GrantSuperAdminUseCase(
    deps.users,
    deps.roles,
    deps.log,
    deps.transaction,
  );
  return { ...deps, useCase };
};

describe('GrantSuperAdminUseCase', () => {
  it('should grant super-admin as github:<login> and log it, inside one transaction', async () => {
    const { useCase, roles, log, transaction } = setup();

    const outcome = await useCase.execute({
      operator,
      targetUserId: 'target-1',
    });

    expect(outcome).toBe('granted');
    expect(transaction.run).toHaveBeenCalledTimes(1);
    expect(roles.grantReplacing).toHaveBeenCalledWith(
      'target-1',
      'super_admin',
      'github:adem02',
    );
    const [entry] = log.append.mock.calls[0];
    expect(entry.action).toBe('super_admin.granted');
    expect(entry.metadata).toEqual({ runId: '123', previousRole: 'user' });
  });

  it('should replace a lower role and log which one it was', async () => {
    const { useCase, log } = setup({ targetRole: 'moderator' });

    await useCase.execute({ operator, targetUserId: 'target-1' });

    const [entry] = log.append.mock.calls[0];
    expect(entry.metadata).toEqual({ runId: '123', previousRole: 'moderator' });
  });

  it('should change nothing and log nothing for someone already super-admin', async () => {
    const { useCase, roles, log } = setup({ targetRole: 'super_admin' });

    const outcome = await useCase.execute({
      operator,
      targetUserId: 'target-1',
    });

    expect(outcome).toBe('already_super_admin');
    expect(roles.grantReplacing).not.toHaveBeenCalled();
    expect(log.append).not.toHaveBeenCalled();
  });

  it('should log nothing when the write changed nothing', async () => {
    const { useCase, log } = setup({ writeSucceeds: false });

    expect(await useCase.execute({ operator, targetUserId: 'target-1' })).toBe(
      'already_super_admin',
    );
    expect(log.append).not.toHaveBeenCalled();
  });

  it.each([
    ['an unknown user', null],
    ['a deleted account', makeUser('target-1', 'compte-supprime-0123456789ab')],
    ['the system account', makeUser('system-placegratos', 'PlaceGratos')],
  ])('should answer not found for %s', async (_label, target) => {
    const { useCase, roles } = setup({ target });

    await expect(
      useCase.execute({ operator, targetUserId: 'target-1' }),
    ).rejects.toThrow(ResourceNotFoundException);
    expect(roles.grantReplacing).not.toHaveBeenCalled();
  });
});
