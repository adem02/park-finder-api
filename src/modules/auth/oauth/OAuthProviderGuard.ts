import {
  ExecutionContext,
  Injectable,
  Logger,
  mixin,
  type Type,
} from '@nestjs/common';
import { AuthGuard, type IAuthGuard } from '@nestjs/passport';
import { OAuthProviders, type OAuthProvider } from './OAuthProviders';
import type { Request } from 'express';
import { describeOAuthFailure, rememberOAuthFailure } from './oauth-failure';

/**
 * Passport guard for a social provider that never answers with a JSON error:
 * the flow is a browser navigation, so the controller redirects back to the PWA
 * with an error code instead.
 * - Provider not configured: the guard lets the request through without a user.
 * - Consent refused, invalid state, provider error: no user either. The reason is logged (the
 *   provider's error code, never the authorization code nor a token), otherwise a failure
 *   such as a wrong client secret leaves no trace.
 */
export function OAuthProviderGuard(provider: OAuthProvider): Type<IAuthGuard> {
  @Injectable()
  class Guard extends AuthGuard(provider) {
    private readonly logger = new Logger('OAuth');

    constructor(private readonly providers: OAuthProviders) {
      super();
    }

    async canActivate(context: ExecutionContext): Promise<boolean> {
      if (!this.providers.isConfigured(provider)) return true;
      try {
        return (await super.canActivate(context)) as boolean;
      } catch (error) {
        this.logFailure(error, undefined);
        return true;
      }
    }

    handleRequest<TUser>(
      error: unknown,
      user: TUser,
      info?: unknown,
      context?: ExecutionContext,
    ): TUser | null {
      if (!user) {
        this.logFailure(error, info);
        if (context) {
          rememberOAuthFailure(
            context.switchToHttp().getRequest<Request>(),
            error,
          );
        }
      }
      return user || null;
    }

    private logFailure(error: unknown, info: unknown): void {
      const failure = describeOAuthFailure(error, info);
      this.logger.warn({
        msg: `${provider} sign-in failed: ${failure.code ?? failure.kind}`,
        provider,
        ...failure,
      });
    }

    /**
     * Google: always show the account chooser. Signing out of PlaceGratos does not sign
     * out of Google, so without it the user would be signed back in silently, with no
     * way to pick another account or to cancel.
     */
    getAuthenticateOptions(): Record<string, string> | undefined {
      return provider === 'google' ? { prompt: 'select_account' } : undefined;
    }
  }

  return mixin(Guard);
}

export const GoogleOAuthGuard = OAuthProviderGuard('google');
export const AppleOAuthGuard = OAuthProviderGuard('apple');
