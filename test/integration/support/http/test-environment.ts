import { useIntegrationDatabase } from '../database/create-test-database';

/**
 * Imported first by create-test-app.ts, for its side effect: AppModule validates the environment
 * as soon as it is loaded (ConfigModule.forRoot), so DATABASE_URL and the variables the app
 * requires must be set before. CI has no .env file; a local .env keeps its own values.
 */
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

useIntegrationDatabase();
for (const [name, value] of Object.entries(TEST_ENV_DEFAULTS)) {
  process.env[name] ??= value;
}
