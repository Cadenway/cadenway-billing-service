import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

import { ConfigError, loadConfig } from '@cadenway/nest-common';
import { describe, expect, it } from 'vitest';

import { appConfigSchema, migrationConfigSchema } from './app-config.js';

describe('appConfigSchema', () => {
  const trustedIssuers: string =
    '{"api-gateway":[{"kty":"OKP","crv":"Ed25519","x":"MVZQc5h6AXxnMpaBTaYw5kI-yWWawl6zp8Srhuf5NK0","kid":"local-placeholder"}]}';
  const complete: Readonly<Record<string, string>> = {
    PORT: '3012',
    DATABASE_URL: 'postgres://billing_app:billing_app@localhost:5432/billing',
    NATS_URL: 'nats://localhost:4222',
    NATS_USER: 'billing',
    NATS_PASSWORD: 'billing',
    INTERNAL_TOKEN_AUDIENCE: 'billing-service',
    INTERNAL_TOKEN_TRUSTED_ISSUERS: trustedIssuers,
  };

  it('reads the variables of the service with the defaults of the kit', () => {
    expect(loadConfig(appConfigSchema, complete)).toEqual({
      NODE_ENV: 'production',
      PORT: 3012,
      LOG_LEVEL: 'info',
      LOG_PRETTY: false,
      DATABASE_URL: 'postgres://billing_app:billing_app@localhost:5432/billing',
      DATABASE_TRANSACTION_MAX_ATTEMPTS: 3,
      NATS_URL: 'nats://localhost:4222',
      NATS_USER: 'billing',
      NATS_PASSWORD: 'billing',
      BILLING_USAGE_ENABLED: false,
      BILLING_API_USAGE_METERING_ENABLED: false,
      BILLING_AUTOMATION_RUN_METERING_ENABLED: false,
      BILLING_QUOTA_THRESHOLD_V2_ENABLED: false,
      BILLING_STRIPE_WEBHOOK_MODE: 'test',
      BILLING_STRIPE_SETTLEMENT_ENABLED: false,
      BILLING_STRIPE_FREE_RETURN_ENABLED: false,
      BILLING_STRIPE_WEBHOOK_INBOX_ENABLED: false,
      BILLING_SEAT_DECREASE_ENABLED: false,
      BILLING_SALES_REQUESTS_ENABLED: false,
      BILLING_NEW_FREE_LIMITS_ENABLED: false,
      BILLING_ORGANIZATION_DELETION_ENABLED: false,
      BILLING_WEB_BILLING_PATH: '/organization/billing',
      INTERNAL_TOKEN_AUDIENCE: 'billing-service',
      INTERNAL_TOKEN_TRUSTED_ISSUERS: {
        'api-gateway': [
          {
            kty: 'OKP',
            crv: 'Ed25519',
            x: 'MVZQc5h6AXxnMpaBTaYw5kI-yWWawl6zp8Srhuf5NK0',
            kid: 'local-placeholder',
          },
        ],
      },
    });
  });

  it('starts with the defaults deploy/compose.yaml passes for every unset setting', () => {
    const compose = readFileSync(new URL('../../deploy/compose.yaml', import.meta.url), 'utf8');
    const defaults: Record<string, string> = {};
    for (const match of compose.matchAll(/^ {6}([A-Z_]+): \$\{[A-Z_]+:-([^}]*)\}$/gmu)) {
      const [, name, value] = match;
      if (name !== undefined) defaults[name] = value ?? '';
    }
    expect(Object.keys(defaults)).toEqual(
      expect.arrayContaining([
        'BILLING_STRIPE_SETTLEMENT_ENABLED',
        'BILLING_STRIPE_API_KEY',
        'BILLING_STRIPE_TEAM_PRICE_IDS',
        'BILLING_STRIPE_PORTAL_CONFIGURATION_ID',
        'BILLING_WEB_ORIGIN',
        'BILLING_SEAT_DECREASE_ENABLED',
        'IDENTITY_SERVICE_URL',
      ]),
    );
    expect(() => loadConfig(appConfigSchema, { ...complete, ...defaults })).not.toThrow();
    expect(() =>
      loadConfig(appConfigSchema, {
        ...complete,
        ...defaults,
        BILLING_STRIPE_SETTLEMENT_ENABLED: 'true',
        BILLING_SEAT_DECREASE_ENABLED: 'true',
        BILLING_STRIPE_API_KEY: 'rk_test_fixture',
        BILLING_STRIPE_WEBHOOK_SECRETS: '["whsec_fixture"]',
        BILLING_STRIPE_TEAM_PRICE_IDS: '["price_team_month","price_team_year"]',
        BILLING_STRIPE_TEAM_MONTHLY_PRICE_ID: 'price_team_month',
        BILLING_STRIPE_TEAM_YEARLY_PRICE_ID: 'price_team_year',
        BILLING_STRIPE_PORTAL_CONFIGURATION_ID: 'bpc_fixture',
        BILLING_WEB_ORIGIN: 'https://app.cadenway.example',
      }),
    ).not.toThrow();
  });

  it('trusts automation-service keys alongside the gateway and none when the list is empty', () => {
    const automationKey = {
      kty: 'OKP',
      crv: 'Ed25519',
      x: 'MVZQc5h6AXxnMpaBTaYw5kI-yWWawl6zp8Srhuf5NK0',
      kid: 'automation-fixture',
    };
    const trusted = loadConfig(appConfigSchema, {
      ...complete,
      AUTOMATION_SERVICE_INTERNAL_TOKEN_PUBLIC_JWKS: JSON.stringify(automationKey),
      BILLING_QUOTA_THRESHOLD_V2_ENABLED: 'true',
    });
    expect(trusted.BILLING_QUOTA_THRESHOLD_V2_ENABLED).toBe(true);
    expect(trusted.INTERNAL_TOKEN_TRUSTED_ISSUERS).toEqual({
      'api-gateway': [expect.objectContaining({ kid: 'local-placeholder' })],
      'automation-service': [automationKey],
    });

    const untrusted = loadConfig(appConfigSchema, {
      ...complete,
      AUTOMATION_SERVICE_INTERNAL_TOKEN_PUBLIC_JWKS: '',
    });
    expect(Object.keys(untrusted.INTERNAL_TOKEN_TRUSTED_ISSUERS)).toEqual(['api-gateway']);
  });

  it('accepts the committed .env.example as it is', () => {
    const example: NodeJS.Dict<string> = parseEnv(
      readFileSync(new URL('../../.env.example', import.meta.url), 'utf8'),
    );

    expect(() => loadConfig(appConfigSchema, example)).not.toThrow();
    expect(() => loadConfig(migrationConfigSchema, example)).not.toThrow();
  });

  it('loads a mode and two overlapping webhook keys for rotation', () => {
    expect(
      loadConfig(appConfigSchema, {
        ...complete,
        BILLING_STRIPE_WEBHOOK_MODE: 'live',
        BILLING_STRIPE_WEBHOOK_SECRETS: JSON.stringify(['whsec_current', 'whsec_previous']),
      }),
    ).toMatchObject({
      BILLING_STRIPE_WEBHOOK_MODE: 'live',
      BILLING_STRIPE_WEBHOOK_SECRETS: ['whsec_current', 'whsec_previous'],
    });
  });

  it('reports malformed webhook key configuration without printing the keys', () => {
    const malformed = {
      ...complete,
      BILLING_STRIPE_WEBHOOK_SECRETS: '["whsec_placeholder", broken]',
    };
    expect(() => loadConfig(appConfigSchema, malformed)).toThrow(/BILLING_STRIPE_WEBHOOK_SECRETS/u);
    expect(() => loadConfig(appConfigSchema, malformed)).not.toThrow(/whsec_placeholder/u);
  });

  it('requires a mode-matched API key, endpoint keys and prices before enabling settlement', () => {
    const config = {
      ...complete,
      BILLING_STRIPE_SETTLEMENT_ENABLED: 'true',
      BILLING_STRIPE_API_KEY: 'rk_live_fixture',
    };
    expect(() => loadConfig(appConfigSchema, config)).toThrow(
      /BILLING_STRIPE_API_KEY[\s\S]*BILLING_STRIPE_WEBHOOK_SECRETS[\s\S]*BILLING_STRIPE_TEAM_PRICE_IDS/u,
    );
    expect(() => loadConfig(appConfigSchema, config)).not.toThrow(/rk_live_fixture/u);
    expect(
      loadConfig(appConfigSchema, {
        ...config,
        BILLING_STRIPE_API_KEY: 'rk_test_fixture',
        BILLING_STRIPE_WEBHOOK_SECRETS: '["whsec_fixture"]',
        BILLING_STRIPE_TEAM_PRICE_IDS: '["price_fixture"]',
      }),
    ).toMatchObject({ BILLING_STRIPE_SETTLEMENT_ENABLED: true });
  });

  it('requires settlement before admitting Stripe deliveries into the inbox', () => {
    const enabled = { ...complete, BILLING_STRIPE_WEBHOOK_INBOX_ENABLED: 'true' };
    expect(() => loadConfig(appConfigSchema, enabled)).toThrow(
      /BILLING_STRIPE_WEBHOOK_INBOX_ENABLED/u,
    );
    expect(
      loadConfig(appConfigSchema, {
        ...enabled,
        BILLING_STRIPE_SETTLEMENT_ENABLED: 'true',
        BILLING_STRIPE_API_KEY: 'rk_test_fixture',
        BILLING_STRIPE_WEBHOOK_SECRETS: '["whsec_fixture"]',
        BILLING_STRIPE_TEAM_PRICE_IDS: '["price_fixture"]',
      }),
    ).toMatchObject({ BILLING_STRIPE_WEBHOOK_INBOX_ENABLED: true });
  });

  it('requires both source origins and the signing key when usage is enabled', () => {
    const enabled = { ...complete, BILLING_USAGE_ENABLED: 'true' };

    expect(() => loadConfig(appConfigSchema, enabled)).toThrow(
      /ORGANIZATION_SERVICE_URL[\s\S]*STORAGE_SERVICE_URL[\s\S]*INTERNAL_TOKEN_PRIVATE_JWK/u,
    );
  });

  it('requires the organization origin and the signing key to recover deleted organizations', () => {
    const enabled = { ...complete, BILLING_ORGANIZATION_DELETION_ENABLED: 'true' };
    expect(() => loadConfig(appConfigSchema, enabled)).toThrow(
      /ORGANIZATION_SERVICE_URL[\s\S]*INTERNAL_TOKEN_PRIVATE_JWK/u,
    );
    expect(
      loadConfig(appConfigSchema, {
        ...enabled,
        ORGANIZATION_SERVICE_URL: 'http://organization-service:3011',
        INTERNAL_TOKEN_PRIVATE_JWK: JSON.stringify({
          ...generateKeyPairSync('ed25519').privateKey.export({ format: 'jwk' }),
          kid: 'billing-fixture',
        }),
      }),
    ).toMatchObject({ BILLING_ORGANIZATION_DELETION_ENABLED: true });
  });

  it('requires settlement before enabling a verified return to Free', () => {
    const enabled = { ...complete, BILLING_STRIPE_FREE_RETURN_ENABLED: 'true' };
    expect(() => loadConfig(appConfigSchema, enabled)).toThrow(
      /BILLING_STRIPE_FREE_RETURN_ENABLED/u,
    );
    expect(
      loadConfig(appConfigSchema, {
        ...enabled,
        BILLING_STRIPE_SETTLEMENT_ENABLED: 'true',
        BILLING_STRIPE_API_KEY: 'rk_test_fixture',
        BILLING_STRIPE_WEBHOOK_SECRETS: '["whsec_fixture"]',
        BILLING_STRIPE_TEAM_PRICE_IDS: '["price_fixture"]',
      }),
    ).toMatchObject({ BILLING_STRIPE_FREE_RETURN_ENABLED: true });
  });

  it('requires configured settlement, a Team price and the initial Checkout authorities', () => {
    const config = {
      ...complete,
      BILLING_STRIPE_CHECKOUT_PRICE_ID: 'price_checkout',
      BILLING_STRIPE_TEAM_PRICE_IDS: '["price_different"]',
    };
    const result = appConfigSchema.safeParse(config);
    if (result.success) throw new Error('Incomplete Checkout configuration was accepted.');
    expect(result.error.issues.map(({ path }) => path[0])).toEqual([
      'BILLING_STRIPE_CHECKOUT_PRICE_ID',
      'BILLING_STRIPE_CHECKOUT_SUCCESS_URL',
      'BILLING_STRIPE_CHECKOUT_CANCEL_URL',
      'ORGANIZATION_SERVICE_URL',
      'INTERNAL_TOKEN_PRIVATE_JWK',
    ]);
  });

  it('offers only allowed Team prices per interval, read with a mode-matched key', () => {
    const offered = {
      ...complete,
      BILLING_STRIPE_TEAM_PRICE_IDS: '["price_team_month"]',
      BILLING_STRIPE_TEAM_MONTHLY_PRICE_ID: 'price_team_month',
      BILLING_STRIPE_TEAM_YEARLY_PRICE_ID: 'price_team_year',
    };
    const result = appConfigSchema.safeParse(offered);
    if (result.success) throw new Error('An unlisted offered price was accepted.');
    expect(result.error.issues.map(({ path }) => path[0])).toEqual([
      'BILLING_STRIPE_TEAM_YEARLY_PRICE_ID',
      'BILLING_STRIPE_API_KEY',
    ]);
    expect(
      loadConfig(appConfigSchema, {
        ...offered,
        BILLING_STRIPE_TEAM_PRICE_IDS: '["price_team_month","price_team_year"]',
        BILLING_STRIPE_API_KEY: 'rk_test_fixture',
      }),
    ).toMatchObject({ BILLING_STRIPE_TEAM_YEARLY_PRICE_ID: 'price_team_year' });
  });

  it('requires a mode-matched Stripe key to enable linked invoice reads', () => {
    const cursorKey = Buffer.alloc(32, 7).toString('base64url');
    const linkedInvoices = { ...complete, BILLING_STRIPE_INVOICE_CURSOR_KEY: cursorKey };
    expect(() => loadConfig(appConfigSchema, linkedInvoices)).toThrow(/BILLING_STRIPE_API_KEY/u);
    expect(() =>
      loadConfig(appConfigSchema, { ...linkedInvoices, BILLING_STRIPE_API_KEY: 'rk_live_fixture' }),
    ).toThrow(/BILLING_STRIPE_API_KEY/u);
    expect(
      loadConfig(appConfigSchema, { ...linkedInvoices, BILLING_STRIPE_API_KEY: 'rk_test_fixture' }),
    ).toMatchObject({ BILLING_STRIPE_INVOICE_CURSOR_KEY: cursorKey });
  });

  it('refuses credentials and paths in the internal source origins without echoing them', () => {
    const config = {
      ...complete,
      ORGANIZATION_SERVICE_URL: 'https://billing:example-credential@organization.local',
      STORAGE_SERVICE_URL: 'https://storage.local/example-path',
    };

    expect(() => loadConfig(appConfigSchema, config)).toThrow(
      /ORGANIZATION_SERVICE_URL[\s\S]*STORAGE_SERVICE_URL/u,
    );
    expect(() => loadConfig(appConfigSchema, config)).not.toThrow(
      /example-credential|example-path/u,
    );
  });

  it('refuses to start without the database, the broker, the audience or the trusted issuers', () => {
    expect(() => loadConfig(appConfigSchema, { PORT: '3012' })).toThrow(ConfigError);
    try {
      loadConfig(appConfigSchema, { PORT: '3012' });
    } catch (error) {
      const issues: readonly string[] = (error as ConfigError).issues;
      expect(issues.map((issue) => issue.split(':')[0])).toEqual(
        expect.arrayContaining([
          'DATABASE_URL',
          'NATS_URL',
          'INTERNAL_TOKEN_AUDIENCE',
          'INTERNAL_TOKEN_TRUSTED_ISSUERS',
        ]),
      );
    }
  });

  it('refuses a database URL that is not PostgreSQL, without printing it', () => {
    const secret: string = 'mysql://billing_app:s3cret@localhost/billing';

    expect(() => loadConfig(appConfigSchema, { ...complete, DATABASE_URL: secret })).toThrow(
      /DATABASE_URL/u,
    );
    expect(() => loadConfig(appConfigSchema, { ...complete, DATABASE_URL: secret })).not.toThrow(
      /s3cret/u,
    );
  });

  it('refuses a broker URL that is not NATS, without printing it', () => {
    const secret: string = 'http://billing:s3cret@localhost:4222';

    expect(() => loadConfig(appConfigSchema, { ...complete, NATS_URL: secret })).toThrow(
      /NATS_URL/u,
    );
    expect(() => loadConfig(appConfigSchema, { ...complete, NATS_URL: secret })).not.toThrow(
      /s3cret/u,
    );
  });

  it('refuses a private key listed as a verification key', () => {
    const withPrivateKey: string = trustedIssuers.replace('"kid"', `"d":"${'A'.repeat(43)}","kid"`);

    expect(() =>
      loadConfig(appConfigSchema, { ...complete, INTERNAL_TOKEN_TRUSTED_ISSUERS: withPrivateKey }),
    ).toThrow(/INTERNAL_TOKEN_TRUSTED_ISSUERS/u);
  });

  it('does not read the migrator URL: the running service never needs it', () => {
    expect(loadConfig(appConfigSchema, complete)).not.toHaveProperty('MIGRATION_DATABASE_URL');
  });
});

describe('migrationConfigSchema', () => {
  it('reads the URL of the migrator role', () => {
    expect(
      loadConfig(migrationConfigSchema, {
        MIGRATION_DATABASE_URL:
          'postgres://billing_migrator:billing_migrator@localhost:5432/billing',
      }),
    ).toEqual({
      MIGRATION_DATABASE_URL: 'postgres://billing_migrator:billing_migrator@localhost:5432/billing',
    });
  });

  it('names MIGRATION_DATABASE_URL when it is missing', () => {
    expect(() =>
      loadConfig(migrationConfigSchema, {
        DATABASE_URL: 'postgres://billing_app:billing_app@localhost:5432/billing',
      }),
    ).toThrow(/MIGRATION_DATABASE_URL: required, not set/u);
  });

  it('names MIGRATION_DATABASE_URL when it is not a PostgreSQL URL, without printing it', () => {
    const secret: string = 'mysql://billing_migrator:s3cret@localhost/billing';

    expect(() => loadConfig(migrationConfigSchema, { MIGRATION_DATABASE_URL: secret })).toThrow(
      /MIGRATION_DATABASE_URL: Expected the postgres:\/\/ URL of the migrator role/u,
    );
    expect(() => loadConfig(migrationConfigSchema, { MIGRATION_DATABASE_URL: secret })).not.toThrow(
      /s3cret/u,
    );
  });
});
