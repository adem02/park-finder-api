import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface';

/** `CORS_ORIGIN` is a comma-separated list of origins, e.g. `http://localhost:5190,https://app.parkfinder.fr`. */
export function parseCorsOrigins(value: string): string[] {
  return value
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}

/**
 * Credentials (the refresh cookie) require an explicit origin list: browsers refuse
 * `Access-Control-Allow-Origin: *` with credentials. `*` is tolerated outside production
 * by reflecting the caller's origin, and rejected in production.
 */
/**
 * How long the browser may reuse a preflight answer (OPTIONS). Without it Chrome keeps it 5 s, so
 * nearly every authenticated call cost one more round trip (≈ 2 s on Slow 4G). Chrome caps it at
 * 2 h, Firefox at 24 h.
 */
export const CORS_PREFLIGHT_MAX_AGE_SECONDS = 86_400;

export function buildCorsOptions(
  corsOrigin: string,
  nodeEnv: string,
): { options: CorsOptions; allowsAnyOrigin: boolean } {
  const origins = parseCorsOrigins(corsOrigin);
  const allowsAnyOrigin = origins.includes('*');

  if (allowsAnyOrigin && nodeEnv === 'production') {
    throw new Error(
      'CORS_ORIGIN=* is not allowed in production: list the allowed origins.',
    );
  }

  return {
    options: {
      origin: allowsAnyOrigin ? true : origins,
      credentials: true,
      maxAge: CORS_PREFLIGHT_MAX_AGE_SECONDS,
    },
    allowsAnyOrigin,
  };
}
