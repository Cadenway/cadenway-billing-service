import {
  baseConfigShape,
  internalTokenSignerConfigShape,
  internalTokenVerifierConfigShape,
} from '@cadenway/nest-common';
import type {
  BaseConfig,
  InternalTokenSignerConfig,
  InternalTokenVerifierConfig,
} from '@cadenway/nest-common';
import { databaseConfigShape } from '@cadenway/nest-common/database';
import type { DatabaseConfig } from '@cadenway/nest-common/database';
import { messagingConfigShape } from '@cadenway/nest-messaging';
import type { MessagingConfig } from '@cadenway/nest-messaging';
import { z } from 'zod';

/**
 * Type AppConfig
 *
 * @description
 * Variables the running service reads, validated when the application is created: by `loadConfig`
 * in `main.ts` for the options of `createApplication`, and by `ConfigModule` for the providers that
 * inject `CONFIG`.
 *
 * - `NODE_ENV`, `PORT`, `LOG_LEVEL`, `LOG_PRETTY`: `baseConfigShape` of `@cadenway/nest-common`;
 *   `PORT` is required, the others default to `production`, `info` and `false`.
 * - `DATABASE_URL`: the application role of this service's own database (`billing_app`), subject to
 *   row-level security and holding no DDL right.
 * - `DATABASE_TRANSACTION_MAX_ATTEMPTS`: total attempts for retryable PostgreSQL transactions,
 *   defaulting to 3. Use 1 to disable retries.
 * - `NATS_URL`, `NATS_USER`, `NATS_PASSWORD`: `messagingConfigShape` of `@cadenway/nest-messaging`.
 *   `NATS_URL` is required; the user (`billing`) and its password are optional for the kit, which
 *   accepts an anonymous local broker, but every broker of Cadenway refuses a connection without
 *   them.
 * - `INTERNAL_TOKEN_AUDIENCE` and `INTERNAL_TOKEN_TRUSTED_ISSUERS`: the `aud` this service accepts
 *   and the public keys of the backends allowed to call it.
 * - `BILLING_USAGE_ENABLED` enables the projection worker and retained event consumers.
 * - `BILLING_API_USAGE_METERING_ENABLED` and `BILLING_AUTOMATION_RUN_METERING_ENABLED` start the
 *   durables that count monthly API calls and automation runs; a disabled metric's consumer never
 *   starts, and `getBillingUsageInternal` and `getBillingQuotaStatusInternal` answer 503 while
 *   either flag is off.
 * - `BILLING_QUOTA_THRESHOLD_V2_ENABLED` publishes `quota.threshold-reached.v2`: the twin of each
 *   v1 seat or storage crossing, and the monthly API call and automation run crossings. Off, only v1
 *   is published and no monthly crossing is recorded.
 * - `AUTOMATION_SERVICE_INTERNAL_TOKEN_PUBLIC_JWKS` adds automation-service, which reads the quota
 *   status, to the trusted issuers, like the organization and storage keys; empty trusts none.
 * - `BILLING_STRIPE_WEBHOOK_MODE` and `BILLING_STRIPE_WEBHOOK_SECRETS` select the verified
 *   delivery mode and active endpoint keys.
 * - `BILLING_STRIPE_SETTLEMENT_ENABLED`, `BILLING_STRIPE_API_KEY` and
 *   `BILLING_STRIPE_TEAM_PRICE_IDS` gate and configure canonical provider settlement.
 * - `BILLING_STRIPE_FREE_RETURN_ENABLED` allows verified cancellation to restore Free limits.
 * - `BILLING_STRIPE_WEBHOOK_INBOX_ENABLED` admits eligible deliveries before settlement.
 * - `BILLING_NEW_FREE_LIMITS_ENABLED` commits the current Free allowance (ten seats, 5 GB) for every
 *   return to Free and migrates organizations still on the former five seats and 2 GB; enable it
 *   only once organization-service and storage-service accept a Free snapshot with those limits.
 * - `BILLING_SALES_REQUESTS_ENABLED` accepts Enterprise sales requests and lists their event as
 *   restricted; `IDENTITY_SERVICE_URL` locates the verified address of the requester.
 * - `BILLING_SEAT_DECREASE_ENABLED` allows scheduled seat decreases and Team seat limits equal to
 *   the billed quantity, below the Free seats; enable it once Organization applies a lower Team
 *   seat limit under its seat admission lock.
 * - `BILLING_STRIPE_INVOICE_CURSOR_KEY` enables linked invoice reads and seals their cursors.
 * - `BILLING_STRIPE_PORTAL_CONFIGURATION_ID` enables Billing Portal sessions with that Stripe
 *   portal configuration; they return to `BILLING_WEB_ORIGIN` followed by the requested path or
 *   `BILLING_WEB_BILLING_PATH`.
 * - `BILLING_STRIPE_TEAM_MONTHLY_PRICE_ID` and `BILLING_STRIPE_TEAM_YEARLY_PRICE_ID` name the allowed
 *   Team prices the plan catalog and Checkout offer per interval.
 * - `BILLING_ORGANIZATION_DELETION_ENABLED` consumes `organization.deleted.v1`, recovers missed
 *   deletions from organization-service's export and erases the Billing rows of each deleted
 *   organization after cancelling its Stripe subscription; it requires `ORGANIZATION_SERVICE_URL`
 *   and `INTERNAL_TOKEN_PRIVATE_JWK`.
 * - `ORGANIZATION_SERVICE_URL`, `STORAGE_SERVICE_URL` and `INTERNAL_TOKEN_PRIVATE_JWK`
 *   identify and authenticate the authority reads when the worker is enabled.
 *
 * `OTEL_EXPORTER_OTLP_ENDPOINT` is read by `telemetry.ts`, before the application exists.
 *
 */
export type AppConfig = BaseConfig &
  DatabaseConfig &
  MessagingConfig &
  InternalTokenVerifierConfig & {
    readonly BILLING_USAGE_ENABLED: boolean;
    readonly BILLING_API_USAGE_METERING_ENABLED: boolean;
    readonly BILLING_AUTOMATION_RUN_METERING_ENABLED: boolean;
    readonly BILLING_QUOTA_THRESHOLD_V2_ENABLED: boolean;
    readonly BILLING_STRIPE_WEBHOOK_MODE: 'test' | 'live';
    readonly BILLING_STRIPE_WEBHOOK_SECRETS?: readonly string[] | undefined;
    readonly BILLING_STRIPE_SETTLEMENT_ENABLED: boolean;
    readonly BILLING_STRIPE_FREE_RETURN_ENABLED: boolean;
    readonly BILLING_STRIPE_WEBHOOK_INBOX_ENABLED: boolean;
    readonly BILLING_SEAT_DECREASE_ENABLED: boolean;
    readonly BILLING_SALES_REQUESTS_ENABLED: boolean;
    readonly BILLING_NEW_FREE_LIMITS_ENABLED: boolean;
    readonly BILLING_ORGANIZATION_DELETION_ENABLED: boolean;
    readonly IDENTITY_SERVICE_URL?: string | undefined;
    readonly BILLING_STRIPE_API_KEY?: string | undefined;
    readonly BILLING_STRIPE_TEAM_PRICE_IDS?: readonly string[] | undefined;
    readonly BILLING_STRIPE_INVOICE_CURSOR_KEY?: string | undefined;
    readonly BILLING_STRIPE_CHECKOUT_PRICE_ID?: string | undefined;
    readonly BILLING_STRIPE_PORTAL_CONFIGURATION_ID?: string | undefined;
    readonly BILLING_WEB_ORIGIN?: string | undefined;
    readonly BILLING_WEB_BILLING_PATH: string;
    readonly BILLING_STRIPE_TEAM_MONTHLY_PRICE_ID?: string | undefined;
    readonly BILLING_STRIPE_TEAM_YEARLY_PRICE_ID?: string | undefined;
    readonly BILLING_STRIPE_CHECKOUT_SUCCESS_URL?: string | undefined;
    readonly BILLING_STRIPE_CHECKOUT_CANCEL_URL?: string | undefined;
    readonly ORGANIZATION_SERVICE_URL?: string | undefined;
    readonly STORAGE_SERVICE_URL?: string | undefined;
    readonly INTERNAL_TOKEN_PRIVATE_JWK?: InternalTokenSignerConfig['INTERNAL_TOKEN_PRIVATE_JWK'];
  };

/** Parses a source origin without accepting credentials or a service-specific path. */
function sourceOrigin(service: 'Organization' | 'Storage' | 'Identity'): z.ZodType<string> {
  return z
    .url({ protocol: /^https?$/u, error: `Expected the http:// or https:// origin of ${service}.` })
    .transform((value, context) => {
      const url = new URL(value);
      if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
        context.addIssue({ code: 'custom', message: `Expected the origin of ${service}.` });
        return z.NEVER;
      }
      return url.origin;
    });
}

const checkoutReturnUrl = z.url({ protocol: /^https?$/u }).refine((value) => {
  const url = URL.parse(value);
  if (url === null) return false;
  const loopback =
    ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    url.hostname.endsWith('.localhost');
  return (url.protocol === 'https:' || loopback) && !url.username && !url.password && !url.hash;
}, 'Expected a trusted HTTPS or local loopback Checkout return URL.');

/** Parses a JSON list without exposing configured values in errors. */
function stripeList(schema: z.ZodType<string[]>, message: string): z.ZodType<string[]> {
  return z
    .string()
    .max(2_048)
    .transform((value, context) => {
      try {
        const parsed = schema.safeParse(JSON.parse(value));
        if (parsed.success) return parsed.data;
      } catch {
        // Report only the configuration name and expected shape, without the signing keys.
      }
      context.addIssue({ code: 'custom', message });
      return z.NEVER;
    });
}

const stripeEndpointSecrets = stripeList(
  z
    .array(z.string().regex(/^whsec_[A-Za-z0-9_]{1,255}$/u))
    .min(1)
    .max(2),
  'Expected one or two Stripe endpoint keys as JSON.',
);
const stripeTeamPrices = stripeList(
  z
    .array(z.string().regex(/^price_[A-Za-z0-9_]{1,249}$/u))
    .min(1)
    .max(8),
  'Expected one to eight Stripe Team price IDs as JSON.',
);

const stripePriceId = z.string().regex(/^price_[A-Za-z0-9_]{1,249}$/u);

/**
 * Loads optional public verification keys for one quota owner or enforcer using the kit's
 * validation. An empty value trusts no key for that issuer.
 */
function optionalQuotaIssuer(
  issuer: 'organization-service' | 'storage-service' | 'automation-service',
) {
  return z
    .string()
    .trim()
    .optional()
    .transform((input, context): InternalTokenVerifierConfig['INTERNAL_TOKEN_TRUSTED_ISSUERS'] => {
      if (input === undefined || input === '' || input === 'null') return {};
      try {
        const keys: unknown = JSON.parse(`[${input}]`);
        const parsed = internalTokenVerifierConfigShape.INTERNAL_TOKEN_TRUSTED_ISSUERS.safeParse(
          JSON.stringify({ [issuer]: keys }),
        );
        if (parsed.success) return parsed.data;
      } catch {
        // Report the name and shape of the variable only.
      }
      context.addIssue({
        code: 'custom',
        message: 'Expected comma-separated public Ed25519 JWKs.',
      });
      return z.NEVER;
    });
}

/**
 * Constant appConfigSchema
 *
 * @description
 * Zod schema of `AppConfig`, composed from the shapes of `@cadenway/nest-common` and
 * `@cadenway/nest-messaging` so the names, defaults and validation stay those of the kit. A missing
 * or invalid variable makes `loadConfig` throw a `ConfigError` that names it without printing its
 * value.
 *
 * @type {z.ZodType<AppConfig>}
 */
export const appConfigSchema: z.ZodType<AppConfig> = z
  .object({
    ...baseConfigShape,
    ...databaseConfigShape,
    ...messagingConfigShape,
    ...internalTokenVerifierConfigShape,
    ORGANIZATION_SERVICE_INTERNAL_TOKEN_PUBLIC_JWKS: optionalQuotaIssuer('organization-service'),
    STORAGE_SERVICE_INTERNAL_TOKEN_PUBLIC_JWKS: optionalQuotaIssuer('storage-service'),
    AUTOMATION_SERVICE_INTERNAL_TOKEN_PUBLIC_JWKS: optionalQuotaIssuer('automation-service'),
    BILLING_STRIPE_WEBHOOK_MODE: z.enum(['test', 'live']).default('test'),
    BILLING_STRIPE_WEBHOOK_SECRETS: stripeEndpointSecrets.optional(),
    BILLING_STRIPE_SETTLEMENT_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    BILLING_STRIPE_FREE_RETURN_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    BILLING_STRIPE_WEBHOOK_INBOX_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    BILLING_SEAT_DECREASE_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    BILLING_SALES_REQUESTS_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    BILLING_NEW_FREE_LIMITS_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    BILLING_ORGANIZATION_DELETION_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    IDENTITY_SERVICE_URL: sourceOrigin('Identity').optional(),
    BILLING_STRIPE_API_KEY: z
      .string()
      .regex(/^(?:sk|rk)_(?:test|live)_[A-Za-z0-9_]{1,255}$/u)
      .optional(),
    BILLING_STRIPE_TEAM_PRICE_IDS: stripeTeamPrices.optional(),
    BILLING_STRIPE_CHECKOUT_PRICE_ID: stripePriceId.optional(),
    BILLING_STRIPE_PORTAL_CONFIGURATION_ID: z
      .string()
      .regex(/^bpc_[A-Za-z0-9_]{1,250}$/u)
      .optional(),
    BILLING_WEB_ORIGIN: z
      .url({ protocol: /^https?$/u })
      .transform((value, context) => {
        const url = new URL(value);
        const loopback =
          ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
          url.hostname.endsWith('.localhost');
        if (
          (url.protocol !== 'https:' && !loopback) ||
          url.username ||
          url.password ||
          url.pathname !== '/' ||
          url.search ||
          url.hash
        ) {
          context.addIssue({
            code: 'custom',
            message: 'Expected the HTTPS origin of the web app.',
          });
          return z.NEVER;
        }
        return url.origin;
      })
      .optional(),
    BILLING_WEB_BILLING_PATH: z
      .string()
      .regex(/^\/(?!\/)[A-Za-z0-9._~%/?=&-]{0,511}$/u)
      .default('/organization/billing'),
    BILLING_STRIPE_TEAM_MONTHLY_PRICE_ID: stripePriceId.optional(),
    BILLING_STRIPE_TEAM_YEARLY_PRICE_ID: stripePriceId.optional(),
    BILLING_STRIPE_CHECKOUT_SUCCESS_URL: checkoutReturnUrl.optional(),
    BILLING_STRIPE_CHECKOUT_CANCEL_URL: checkoutReturnUrl.optional(),
    BILLING_STRIPE_INVOICE_CURSOR_KEY: z
      .string()
      .regex(/^[A-Za-z0-9_-]{43}$/u)
      .refine((value) => Buffer.from(value, 'base64url').toString('base64url') === value, {
        message: 'Expected a canonical base64url-encoded 32-byte invoice cursor key.',
      })
      .optional(),
    BILLING_USAGE_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    BILLING_API_USAGE_METERING_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    BILLING_AUTOMATION_RUN_METERING_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    BILLING_QUOTA_THRESHOLD_V2_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    ORGANIZATION_SERVICE_URL: sourceOrigin('Organization').optional(),
    STORAGE_SERVICE_URL: sourceOrigin('Storage').optional(),
    INTERNAL_TOKEN_PRIVATE_JWK:
      internalTokenSignerConfigShape.INTERNAL_TOKEN_PRIVATE_JWK.optional(),
  })
  .superRefine((config, context) => {
    if (config.BILLING_STRIPE_FREE_RETURN_ENABLED && !config.BILLING_STRIPE_SETTLEMENT_ENABLED) {
      context.addIssue({
        code: 'custom',
        path: ['BILLING_STRIPE_FREE_RETURN_ENABLED'],
        message: 'Stripe settlement is required to restore the Free allowance after cancellation.',
      });
    }
    if (config.BILLING_NEW_FREE_LIMITS_ENABLED && !config.BILLING_USAGE_ENABLED) {
      context.addIssue({
        code: 'custom',
        path: ['BILLING_NEW_FREE_LIMITS_ENABLED'],
        message: 'The Free limits migration walks the organizations Billing usage enrolls.',
      });
    }
    if (config.BILLING_SALES_REQUESTS_ENABLED) {
      for (const key of ['IDENTITY_SERVICE_URL', 'INTERNAL_TOKEN_PRIVATE_JWK'] as const) {
        if (config[key] === undefined) {
          context.addIssue({
            code: 'custom',
            path: [key],
            message: 'Required for sales requests.',
          });
        }
      }
      if (!config.BILLING_USAGE_ENABLED) {
        context.addIssue({
          code: 'custom',
          path: ['BILLING_SALES_REQUESTS_ENABLED'],
          message: 'Sales requests report the measured seats in use: enable Billing usage.',
        });
      }
    }
    if (config.BILLING_ORGANIZATION_DELETION_ENABLED) {
      for (const key of ['ORGANIZATION_SERVICE_URL', 'INTERNAL_TOKEN_PRIVATE_JWK'] as const) {
        if (config[key] === undefined) {
          context.addIssue({
            code: 'custom',
            path: [key],
            message: 'Required to recover deleted organizations.',
          });
        }
      }
    }
    if (config.BILLING_SEAT_DECREASE_ENABLED && !config.BILLING_STRIPE_SETTLEMENT_ENABLED) {
      context.addIssue({
        code: 'custom',
        path: ['BILLING_SEAT_DECREASE_ENABLED'],
        message: 'Stripe settlement is required to schedule seat decreases.',
      });
    }
    if (config.BILLING_STRIPE_WEBHOOK_INBOX_ENABLED && !config.BILLING_STRIPE_SETTLEMENT_ENABLED) {
      context.addIssue({
        code: 'custom',
        path: ['BILLING_STRIPE_WEBHOOK_INBOX_ENABLED'],
        message: 'Stripe settlement must stay enabled while accepting deliveries into the inbox.',
      });
    }
    const checkoutPrice = config.BILLING_STRIPE_CHECKOUT_PRICE_ID;
    if (checkoutPrice !== undefined) {
      if (
        !config.BILLING_STRIPE_SETTLEMENT_ENABLED ||
        !config.BILLING_STRIPE_TEAM_PRICE_IDS?.includes(checkoutPrice)
      ) {
        context.addIssue({
          code: 'custom',
          path: ['BILLING_STRIPE_CHECKOUT_PRICE_ID'],
          message: 'Checkout requires enabled settlement and an allowed Team price.',
        });
      }
      for (const key of [
        'BILLING_STRIPE_CHECKOUT_SUCCESS_URL',
        'BILLING_STRIPE_CHECKOUT_CANCEL_URL',
        'ORGANIZATION_SERVICE_URL',
        'INTERNAL_TOKEN_PRIVATE_JWK',
      ] as const) {
        if (config[key] === undefined) {
          context.addIssue({ code: 'custom', path: [key], message: 'Required for Checkout.' });
        }
      }
    }
    for (const key of [
      'BILLING_STRIPE_TEAM_MONTHLY_PRICE_ID',
      'BILLING_STRIPE_TEAM_YEARLY_PRICE_ID',
    ] as const) {
      const offered = config[key];
      if (offered !== undefined && !config.BILLING_STRIPE_TEAM_PRICE_IDS?.includes(offered)) {
        context.addIssue({
          code: 'custom',
          path: [key],
          message: 'An offered Team price must be one of the allowed Team prices.',
        });
      }
    }
    if (
      config.BILLING_STRIPE_PORTAL_CONFIGURATION_ID !== undefined &&
      config.BILLING_WEB_ORIGIN === undefined
    ) {
      context.addIssue({
        code: 'custom',
        path: ['BILLING_WEB_ORIGIN'],
        message: 'Required for the Billing Portal return URL.',
      });
    }
    if (
      config.BILLING_STRIPE_SETTLEMENT_ENABLED ||
      config.BILLING_STRIPE_PORTAL_CONFIGURATION_ID ||
      config.BILLING_STRIPE_INVOICE_CURSOR_KEY ||
      config.BILLING_STRIPE_TEAM_MONTHLY_PRICE_ID ||
      config.BILLING_STRIPE_TEAM_YEARLY_PRICE_ID
    ) {
      const key = config.BILLING_STRIPE_API_KEY;
      if (
        key === undefined ||
        (!key.startsWith(`sk_${config.BILLING_STRIPE_WEBHOOK_MODE}_`) &&
          !key.startsWith(`rk_${config.BILLING_STRIPE_WEBHOOK_MODE}_`))
      ) {
        context.addIssue({
          code: 'custom',
          path: ['BILLING_STRIPE_API_KEY'],
          message: 'Required in the configured Stripe mode for settlement or linked invoice reads.',
        });
      }
    }
    if (config.BILLING_STRIPE_SETTLEMENT_ENABLED) {
      for (const field of [
        'BILLING_STRIPE_WEBHOOK_SECRETS',
        'BILLING_STRIPE_TEAM_PRICE_IDS',
      ] as const) {
        if (config[field] === undefined) {
          context.addIssue({
            code: 'custom',
            path: [field],
            message: 'Required when Stripe settlement is enabled.',
          });
        }
      }
    }
    if (!config.BILLING_USAGE_ENABLED) return;
    for (const key of [
      'ORGANIZATION_SERVICE_URL',
      'STORAGE_SERVICE_URL',
      'INTERNAL_TOKEN_PRIVATE_JWK',
    ] as const) {
      if (config[key] === undefined) {
        context.addIssue({
          code: 'custom',
          path: [key],
          message: 'Required when Billing usage is enabled.',
        });
      }
    }
  })
  .transform(
    ({
      ORGANIZATION_SERVICE_INTERNAL_TOKEN_PUBLIC_JWKS,
      STORAGE_SERVICE_INTERNAL_TOKEN_PUBLIC_JWKS,
      AUTOMATION_SERVICE_INTERNAL_TOKEN_PUBLIC_JWKS,
      ...config
    }): AppConfig => ({
      ...config,
      INTERNAL_TOKEN_TRUSTED_ISSUERS: {
        ...ORGANIZATION_SERVICE_INTERNAL_TOKEN_PUBLIC_JWKS,
        ...STORAGE_SERVICE_INTERNAL_TOKEN_PUBLIC_JWKS,
        ...AUTOMATION_SERVICE_INTERNAL_TOKEN_PUBLIC_JWKS,
        ...config.INTERNAL_TOKEN_TRUSTED_ISSUERS,
      },
    }),
  );

/**
 * Interface MigrationConfig
 *
 * @description
 * Variable the one-off migration container reads (`node dist/migrate.js`). The running service
 * never reads it: only the migrator role may change the structure of the database.
 */
export interface MigrationConfig {
  // #region Properties
  /**
   * Property MIGRATION_DATABASE_URL
   *
   * @description
   * Connection string of the migrator role (`billing_migrator`), which owns the tables and runs the
   * DDL. A secret; cadenway-ops passes it from `BILLING_SERVICE_MIGRATION_DATABASE_URL`.
   *
   * @type {string}
   * @readonly
   */
  readonly MIGRATION_DATABASE_URL: string;
  // #endregion
}

/**
 * Constant migrationConfigSchema
 *
 * @description
 * Zod schema of `MigrationConfig`: a `postgres://` or `postgresql://` URL, like `DATABASE_URL`.
 *
 * @type {z.ZodType<MigrationConfig>}
 */
export const migrationConfigSchema: z.ZodType<MigrationConfig> = z.object({
  MIGRATION_DATABASE_URL: z.url({
    protocol: /^postgres(?:ql)?$/u,
    error: 'Expected the postgres:// URL of the migrator role.',
  }),
});
