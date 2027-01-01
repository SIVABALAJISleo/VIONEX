import { getDrmCapabilities } from './drm.js';

export interface ProviderCheck {
  provider: string;
  configured: boolean;
  mode: 'LIVE' | 'SANDBOX' | 'NOT_CONFIGURED' | 'SELF_HOSTED';
  missingEnvKeys: string[];
}

/**
 * Zero-leak provider readiness validator.
 * Checks presence & minimum entropy WITHOUT ever returning or logging secret values.
 */
export function checkProvidersReadiness(env: NodeJS.ProcessEnv = process.env): {
  overallReadyForProduction: boolean;
  checks: ProviderCheck[];
  drm: ReturnType<typeof getDrmCapabilities>;
} {
  const missing = (keys: string[]) => keys.filter((k) => !env[k] || String(env[k]).trim() === '');

  const cashfreeMissing = missing(['CASHFREE_APP_ID', 'CASHFREE_SECRET_KEY', 'CASHFREE_WEBHOOK_SECRET']);
  const r2Missing = missing(['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET_NAME']);
  const ociMissing = missing(['OCI_NAMESPACE', 'OCI_S3_ACCESS_KEY_ID', 'OCI_S3_SECRET_ACCESS_KEY', 'OCI_COLD_BUCKET_NAME']);
  const b2Missing = missing(['B2_KEY_ID', 'B2_APPLICATION_KEY', 'B2_BUCKET_NAME']);
  const mediamtxMissing = missing(['MEDIAMTX_RTMP_URL', 'MEDIAMTX_WEBHOOK_SECRET']);
  const securityMissing = ['JWT_ACCESS_SECRET', 'COOKIE_SECRET', 'AES_MASTER_KEY_SECRET', 'BYOS_ENCRYPTION_KEY'].filter(
    (k) => !env[k] || String(env[k]).length < 32
  );

  const checks: ProviderCheck[] = [
    {
      provider: 'SECURITY_SECRETS',
      configured: securityMissing.length === 0,
      mode: securityMissing.length === 0 ? 'LIVE' : 'NOT_CONFIGURED',
      missingEnvKeys: securityMissing,
    },
    {
      provider: 'CASHFREE_PG_V3',
      configured: cashfreeMissing.length === 0,
      mode: cashfreeMissing.length > 0 ? 'NOT_CONFIGURED' : env.CASHFREE_ENV === 'PRODUCTION' ? 'LIVE' : 'SANDBOX',
      missingEnvKeys: cashfreeMissing,
    },
    {
      provider: 'CLOUDFLARE_R2_HOT',
      configured: r2Missing.length === 0,
      mode: r2Missing.length === 0 ? 'LIVE' : 'NOT_CONFIGURED',
      missingEnvKeys: r2Missing,
    },
    {
      provider: 'OCI_OBJECT_COLD',
      configured: ociMissing.length === 0,
      mode: ociMissing.length === 0 ? 'LIVE' : 'NOT_CONFIGURED',
      missingEnvKeys: ociMissing,
    },
    {
      provider: 'BACKBLAZE_B2_WARM',
      configured: b2Missing.length === 0,
      mode: b2Missing.length === 0 ? 'LIVE' : 'NOT_CONFIGURED',
      missingEnvKeys: b2Missing,
    },
    {
      provider: 'MEDIAMTX_LIVE_INGEST',
      configured: mediamtxMissing.length === 0,
      mode: mediamtxMissing.length === 0 ? 'SELF_HOSTED' : 'NOT_CONFIGURED',
      missingEnvKeys: mediamtxMissing,
    },
  ];

  const overallReadyForProduction =
    securityMissing.length === 0 && cashfreeMissing.length === 0 && r2Missing.length === 0;

  return { overallReadyForProduction, checks, drm: getDrmCapabilities(env) };
}
