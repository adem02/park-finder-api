import { InternalOAuthError, TokenError } from 'passport-oauth2';
import type { Request } from 'express';
import {
  describeOAuthFailure,
  rememberOAuthFailure,
  rememberedOAuthFailure,
} from '../../../../src/modules/auth/oauth/oauth-failure';
import { OAuthEmailAlreadyUsedException } from '../../../../src/domain/exceptions/OAuthEmailAlreadyUsed.exception';

describe('describeOAuthFailure: why a social sign-in failed, without secrets', () => {
  it('gives the provider code when the token exchange is refused (wrong client secret)', () => {
    const error = new TokenError('Unauthorized', 'invalid_client');

    expect(describeOAuthFailure(error, undefined)).toEqual({
      kind: 'TokenError',
      code: 'invalid_client',
      reason: 'Unauthorized',
    });
  });

  it('gives the HTTP status when the provider answers an error without a code', () => {
    const error = new InternalOAuthError('Failed to fetch user profile', {
      statusCode: 401,
      data: 'nope',
    });

    expect(describeOAuthFailure(error, undefined)).toEqual({
      kind: 'InternalOAuthError',
      status: 401,
      reason: 'Failed to fetch user profile',
    });
  });

  it('cuts a database message before its parameters (emails, names) and shortens it', () => {
    const error = new Error(
      `Failed query: insert into "users" values ($1, $2) params: abc,jean@example.com ${'x'.repeat(300)}`,
    );

    const failure = describeOAuthFailure(error, undefined);

    expect(failure.reason).toBe(
      'Failed query: insert into "users" values ($1, $2)',
    );
    expect(JSON.stringify(failure)).not.toContain('@example.com');
  });

  it('names the database constraint that refused the write, never its value', () => {
    const error = new Error(
      'Failed query: insert into "users" values ($1) params: jean@example.com',
      {
        cause: Object.assign(new Error('duplicate key'), {
          code: '23505',
          constraint: 'users_email_unique',
        }),
      },
    );

    const failure = describeOAuthFailure(error, undefined);

    expect(failure.constraint).toBe('users_email_unique');
    expect(JSON.stringify(failure)).not.toContain('@example.com');
  });

  it('keeps any message under 200 characters', () => {
    const failure = describeOAuthFailure(new Error('y'.repeat(500)), undefined);

    expect(failure.reason).toHaveLength(200);
  });

  it('reports a refusal (consent denied, state mismatch) from Passport info', () => {
    expect(
      describeOAuthFailure(null, {
        message: 'Unable to verify authorization request state.',
      }),
    ).toEqual({
      kind: 'Refused',
      reason: 'Unable to verify authorization request state.',
    });
  });

  it('says only « no user » when Passport gives nothing more', () => {
    expect(describeOAuthFailure(null, undefined)).toEqual({ kind: 'NoUser' });
  });
});

describe('rememberOAuthFailure: the failures the login page explains on their own', () => {
  it('keeps « address already used » for the callback', () => {
    const request = {} as Request;

    rememberOAuthFailure(request, new OAuthEmailAlreadyUsedException());

    expect(rememberedOAuthFailure(request)).toBe('google_email_taken');
  });

  it('keeps nothing for any other failure (generic message)', () => {
    const request = {} as Request;

    rememberOAuthFailure(request, new Error('boom'));

    expect(rememberedOAuthFailure(request)).toBeUndefined();
  });
});
