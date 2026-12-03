import { UpdateProfileUseCase } from '../../../../src/application/user/UpdateProfile.use-case';
import type { UserRepository } from '../../../../src/application/gateway/User.repository';
import { User } from '../../../../src/domain/entities/User';
import { PointsBalanceVO } from '../../../../src/domain/value-objects/PointsBalance.vo';
import { SYSTEM_USER } from '../../../../src/domain/constants/user.constants';
import { ResourceNotFoundException } from '../../../../src/domain/exceptions/ResourceNotFound.exception';
import { UsernameAlreadyTakenException } from '../../../../src/domain/exceptions/UsernameAlreadyTaken.exception';
import { InvalidUsernameLengthException } from '../../../../src/domain/exceptions/InvalidUsernameLength.exception';

const makeUser = (
  overrides: { id?: string; username?: string; photoUrl?: string } = {},
) =>
  User.reconstitute({
    id: overrides.id ?? 'user-1',
    username: overrides.username ?? 'jeandupont',
    email: 'jean@example.com',
    photoUrl: overrides.photoUrl,
    pointsBalance: PointsBalanceVO.create(40),
    createdAt: new Date(),
  });

const makeUserRepository = (
  overrides: Partial<jest.Mocked<UserRepository>> = {},
): jest.Mocked<UserRepository> => ({
  findById: jest.fn().mockResolvedValue(makeUser()),
  findByUsername: jest.fn().mockResolvedValue(null),
  findByEmail: jest.fn(),
  create: jest.fn(),
  updateProfile: jest.fn().mockResolvedValue(undefined),
  updatePointsById: jest.fn(),
  withdrawPointsById: jest.fn(),
  deleteById: jest.fn(),
  anonymize: jest.fn(),
  findStatsByUserId: jest.fn(),
  ...overrides,
});

const run = (
  repository: jest.Mocked<UserRepository>,
  body: { username?: string; removePhoto?: boolean },
) =>
  new UpdateProfileUseCase(repository).execute({ userId: 'user-1', ...body });

describe('UpdateProfileUseCase', () => {
  it('renames, trimming the new username', async () => {
    const repository = makeUserRepository();

    const result = await run(repository, { username: '  camille_r ' });

    expect(repository.findByUsername).toHaveBeenCalledWith('camille_r');
    expect(repository.updateProfile).toHaveBeenCalledWith('user-1', {
      username: 'camille_r',
    });
    expect(result).toEqual({
      id: 'user-1',
      username: 'camille_r',
      photoUrl: null,
    });
  });

  it('refuses a username another account has, whatever the case (409)', async () => {
    const repository = makeUserRepository({
      findByUsername: jest
        .fn()
        .mockResolvedValue(makeUser({ id: 'user-2', username: 'camille_r' })),
    });

    await expect(run(repository, { username: 'Camille_R' })).rejects.toThrow(
      UsernameAlreadyTakenException,
    );
    expect(repository.updateProfile).not.toHaveBeenCalled();
  });

  it('lets someone change only the case of their own username', async () => {
    const repository = makeUserRepository({
      findByUsername: jest.fn().mockResolvedValue(makeUser()),
    });

    await run(repository, { username: 'JeanDupont' });

    expect(repository.updateProfile).toHaveBeenCalledWith('user-1', {
      username: 'JeanDupont',
    });
  });

  it.each([
    ['too short', 'ab', InvalidUsernameLengthException],
    ['reserved', 'PlaceGratos', UsernameAlreadyTakenException],
  ])('applies the sign-up rules: %s', async (_label, username, error) => {
    const repository = makeUserRepository();

    await expect(run(repository, { username })).rejects.toThrow(error);
    expect(repository.updateProfile).not.toHaveBeenCalled();
  });

  it('erases the photo when asked, and changes nothing else', async () => {
    const repository = makeUserRepository({
      findById: jest
        .fn()
        .mockResolvedValue(
          makeUser({ photoUrl: 'https://lh3.googleusercontent.com/a/x' }),
        ),
    });

    const result = await run(repository, { removePhoto: true });

    expect(repository.updateProfile).toHaveBeenCalledWith('user-1', {
      removePhoto: true,
    });
    expect(result).toEqual({
      id: 'user-1',
      username: 'jeandupont',
      photoUrl: null,
    });
  });

  it('writes nothing when nothing changes (same name, no photo to remove)', async () => {
    const repository = makeUserRepository();

    await run(repository, { username: 'jeandupont', removePhoto: true });

    expect(repository.findByUsername).not.toHaveBeenCalled();
    expect(repository.updateProfile).toHaveBeenCalledWith('user-1', {});
  });

  it.each([
    [
      'the system account',
      makeUser({ id: SYSTEM_USER.id, username: SYSTEM_USER.username }),
    ],
    ['a deleted account', makeUser({ username: 'compte-supprime-abc123' })],
    ['an unknown account', null],
  ])('refuses %s (404)', async (_label, user) => {
    const repository = makeUserRepository({
      findById: jest.fn().mockResolvedValue(user),
    });

    await expect(run(repository, { username: 'camille_r' })).rejects.toThrow(
      ResourceNotFoundException,
    );
  });
});
