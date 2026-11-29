import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { App } from 'supertest/types';
import { AppModule } from '../../../../src/app.module';
import { configureApp } from '../../../../src/configure-app';
import { DrizzleService } from '../../../../src/infrastructure/orm/drizzle/Drizzle.service';
import { TOKEN_SERVICE } from '../../../../src/common/constants/injection-tokens.constants';
import type { TokenService } from '../../../../src/application/gateway/Token.service';
import { useIntegrationDatabase } from '../database/create-test-database';
import { resetDatabase } from '../database/reset-database';
import { TestDataFactory } from '../factories/test-data.factory';
import { getStorageToken, ThrottlerStorageService } from '@nestjs/throttler';

/** Variables the app requires at startup but these tests never use (CI has no .env file). */
const TEST_ENV_DEFAULTS: Record<string, string> = {
  JWT_SECRET: '00000000-0000-4000-8000-000000000000',
  JWT_EXPIRES_IN: '15m',
  GOOGLE_CLIENT_ID: 'not-configured',
  GOOGLE_CLIENT_SECRET: 'not-configured',
  GOOGLE_CALLBACK_URL: 'http://localhost:3000/auth/google/callback',
  APPLE_CLIENT_ID: 'not-configured',
  APPLE_TEAM_ID: 'not-configured',
  APPLE_KEY_ID: 'not-configured',
  APPLE_PRIVATE_KEY: 'not-configured',
  APPLE_CALLBACK_URL: 'http://localhost:3000/auth/apple/callback',
  CLOUDINARY_CLOUD_NAME: 'not-configured',
  CLOUDINARY_API_KEY: 'not-configured',
  CLOUDINARY_API_SECRET: 'not-configured',
};

export interface TestApp {
  /** For supertest: `request(testApp.server).get('/users/me')`. */
  server: App;
  factory: TestDataFactory;
  drizzle: DrizzleService;
  /** A real access token, signed like the app does at login. */
  tokenFor(userId: string): Promise<string>;
  /** Back to empty tables and fresh rate limits (call it in afterEach). */
  reset(): Promise<void>;
  close(): Promise<void>;
}

/**
 * The whole API (AppModule), configured like production by configureApp(), on the shared
 * integration database. Tests then check what a client observes over HTTP, not mocked calls.
 */
export async function createTestApp(): Promise<TestApp> {
  useIntegrationDatabase();
  for (const [name, value] of Object.entries(TEST_ENV_DEFAULTS)) {
    process.env[name] ??= value;
  }

  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app: INestApplication<App> = moduleRef.createNestApplication({
    logger: false,
  });
  configureApp(app);
  await app.init();

  const drizzle = app.get(DrizzleService);
  const tokens = app.get<TokenService>(TOKEN_SERVICE);

  return {
    server: app.getHttpServer(),
    factory: new TestDataFactory(drizzle),
    drizzle,
    tokenFor: (userId) => tokens.sign(userId),
    reset: async () => {
      // Every test request comes from the same address: start each test with fresh rate limits.
      app.get<ThrottlerStorageService>(getStorageToken()).storage.clear();
      await resetDatabase(drizzle);
    },
    close: () => app.close(),
  };
}
