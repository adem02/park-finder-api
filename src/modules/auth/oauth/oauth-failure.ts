import type { Request } from 'express';
import { OAuthEmailAlreadyUsedException } from '../../../domain/exceptions/OAuthEmailAlreadyUsed.exception';
import type { OAuthErrorCode } from './OAuthRedirect';

/** What we log when a social sign-in fails: enough to know why, nothing personal or secret. */
export interface OAuthFailure {
  /** Error class (TokenError, InternalOAuthError…) or `Refused` / `NoUser`. */
  kind: string;
  /** OAuth error code from the provider (`invalid_client`, `invalid_grant`, `access_denied`…). */
  code?: string;
  /** HTTP status of the provider's answer, when known. */
  status?: number;
  /** Short reason, cut before any query parameters and at 200 characters. */
  reason?: string;
  /** Database constraint that refused a write (e.g. users_email_unique): its name, never the value. */
  constraint?: string;
}

const MAX_REASON_LENGTH = 200;

const field = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null && key in value
    ? (value as Record<string, unknown>)[key]
    : undefined;

/**
 * A database error message ends with the query parameters (emails, names…): cut them, then
 * shorten. Provider messages (error_description) are kept as they come.
 */
const safeReason = (message: unknown): string | undefined => {
  if (typeof message !== 'string' || message.length === 0) return undefined;
  const withoutParams = message.split(/params:/i)[0]?.trim() ?? '';
  return withoutParams.slice(0, MAX_REASON_LENGTH);
};

/**
 * Describes why the provider's callback gave no user (decisions: never log the authorization
 * code, tokens or the query string). `error` comes from Passport (token exchange, profile, our
 * use case), `info` from a refusal (`access_denied`, state mismatch).
 */
export function describeOAuthFailure(
  error: unknown,
  info: unknown,
): OAuthFailure {
  if (error instanceof Error) {
    const oauthError = field(error, 'oauthError');
    const code = field(error, 'code');
    // Drizzle wraps the database error: the constraint name is on its cause.
    const constraint = field(field(error, 'cause'), 'constraint');
    // The provider's own HTTP status (TokenError.status is Passport's default 500: not kept).
    const status = field(oauthError, 'statusCode');
    return {
      kind: error.name,
      ...(typeof code === 'string' && { code }),
      ...(typeof status === 'number' && { status }),
      ...(typeof constraint === 'string' && { constraint }),
      ...(safeReason(error.message) !== undefined && {
        reason: safeReason(error.message),
      }),
    };
  }
  const message = field(info, 'message');
  if (typeof message === 'string') {
    return { kind: 'Refused', reason: safeReason(message) };
  }
  return { kind: 'NoUser' };
}

/** The failure the PWA can explain better than « cancelled or failed », kept on the request. */
type RequestWithOAuthFailure = Request & { oauthFailureCode?: OAuthErrorCode };

/** Called by the OAuth guard: remembers a failure with its own message for the controller. */
export function rememberOAuthFailure(request: Request, error: unknown): void {
  if (error instanceof OAuthEmailAlreadyUsedException) {
    (request as RequestWithOAuthFailure).oauthFailureCode =
      'google_email_taken';
  }
}

/** Read by the callback: the specific failure code, if the guard remembered one. */
export function rememberedOAuthFailure(
  request: Request,
): OAuthErrorCode | undefined {
  return (request as RequestWithOAuthFailure).oauthFailureCode;
}
