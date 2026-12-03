import { INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import { ConfigType } from '@nestjs/config';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import appConfig from './config/app.config';
import { buildCorsOptions } from './config/cors';
import { requestLogging } from './common/logger/request-logging.middleware';

/**
 * Everything that shapes how a request is handled. Shared by main.ts and the HTTP integration
 * tests, so the tests exercise exactly what production runs (validation, cookies, headers).
 */
export function configureApp(app: INestApplication): void {
  const config = app.get<ConfigType<typeof appConfig>>(appConfig.KEY);

  const cors = buildCorsOptions(config.corsOrigin, config.nodeEnv);
  app.enableCors(cors.options);
  if (cors.allowsAnyOrigin) {
    new Logger('Bootstrap').warn(
      'CORS_ORIGIN=* : every origin is allowed (development only).',
    );
  }

  app.use(requestLogging(new Logger('HTTP')));
  // gzip for JSON answers above 1 KB: nothing in front of the container compresses them (Scaleway).
  app.use(compression());
  app.use(cookieParser());

  app.use(helmet());

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
}
