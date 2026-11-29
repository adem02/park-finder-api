import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { PermissionGuard } from '../../../../src/modules/auth/guards/Permission.guard';
import { RequirePermission } from '../../../../src/modules/auth/decorators/require-permission.decorator';
import { Public } from '../../../../src/modules/auth/decorators/public.decorator';
import { ResolveActorUseCase } from '../../../../src/application/auth/ResolveActor.use-case';
import { ActorVO } from '../../../../src/domain/value-objects/Actor.vo';
import { RoleVO } from '../../../../src/domain/value-objects/Role.vo';

/** Handlers decorated like real controller routes, so the guard reads real metadata. */
class FakeController {
  ordinary() {}
  @Public() open() {}
  @RequirePermission('comment.hide') hideComment() {}
  @RequirePermission('moderators.manage') manageModerators() {}
}

const contextFor = (
  handler: keyof FakeController,
  request: Partial<Request>,
): ExecutionContext =>
  ({
    getHandler: () => FakeController.prototype[handler],
    getClass: () => FakeController,
    switchToHttp: () => ({ getRequest: () => request }),
  }) as unknown as ExecutionContext;

const makeGuard = (stored: string | null = null) => {
  const execute = jest
    .fn()
    .mockImplementation(({ userId }: { userId: string }) =>
      Promise.resolve(ActorVO.create(userId, RoleVO.create(stored))),
    );
  const resolveActor = { execute } as unknown as ResolveActorUseCase;

  return { guard: new PermissionGuard(new Reflector(), resolveActor), execute };
};

const signedIn = (path: string): Partial<Request> => ({
  path,
  user: { userId: 'user-1', expiresAt: new Date() },
});

describe('PermissionGuard', () => {
  it('should let an ordinary route through without reading the role', async () => {
    const { guard, execute } = makeGuard();

    await expect(
      guard.canActivate(contextFor('ordinary', signedIn('/parkings'))),
    ).resolves.toBe(true);
    expect(execute).not.toHaveBeenCalled();
  });

  it('should let a public route through', async () => {
    const { guard } = makeGuard();

    await expect(
      guard.canActivate(contextFor('open', { path: '/moderation/open' })),
    ).resolves.toBe(true);
  });

  it.each(['/moderation', '/moderation/reports', '/admin/users/1/role'])(
    'should refuse a team route %s that declares no permission (deny by default)',
    async (path) => {
      const { guard } = makeGuard('super_admin');

      await expect(
        guard.canActivate(contextFor('ordinary', signedIn(path))),
      ).rejects.toThrow(ForbiddenException);
    },
  );

  it('should not mistake a route that merely starts like a team prefix', async () => {
    const { guard } = makeGuard();

    await expect(
      guard.canActivate(contextFor('ordinary', signedIn('/administrators'))),
    ).resolves.toBe(true);
  });

  it('should refuse a plain user on a route that requires a permission', async () => {
    const { guard } = makeGuard(null);

    await expect(
      guard.canActivate(
        contextFor('hideComment', signedIn('/moderation/comments/1/hide')),
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('should refuse a moderator a permission their role lacks', async () => {
    const { guard } = makeGuard('moderator');

    await expect(
      guard.canActivate(
        contextFor('manageModerators', signedIn('/admin/users/2/role')),
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('should let a moderator through and hand the actor to the route', async () => {
    const { guard } = makeGuard('moderator');
    const request = signedIn('/moderation/comments/1/hide');

    await expect(
      guard.canActivate(contextFor('hideComment', request)),
    ).resolves.toBe(true);
    expect(request.actor?.userId).toBe('user-1');
    expect(request.actor?.role.name).toBe('moderator');
  });

  it('should read the role on every request, so a removed role takes effect at once', async () => {
    const { guard, execute } = makeGuard('moderator');
    const path = '/moderation/comments/1/hide';

    await guard.canActivate(contextFor('hideComment', signedIn(path)));
    execute.mockResolvedValueOnce(
      ActorVO.create('user-1', RoleVO.create(null)),
    );

    await expect(
      guard.canActivate(contextFor('hideComment', signedIn(path))),
    ).rejects.toThrow(ForbiddenException);
    expect(execute).toHaveBeenCalledTimes(2);
  });
});
