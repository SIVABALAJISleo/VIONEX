import { describe, it, expect } from 'vitest';
import {
  buildClearKeyLicense,
  deriveContentKeyMaterial,
  getDrmCapabilities,
  proxyCommercialDrmLicense,
} from '../services/drm.js';
import { checkProvidersReadiness } from '../services/provider-health.js';
import { buildShakaCencArgs } from '../../../../workers/media-pipeline/src/cenc-packager.js';

describe('Multi-DRM (ClearKey/Widevine/FairPlay) & Zero-Leak Provider Readiness', () => {
  it('derives deterministic 128-bit W3C EME ClearKey JWK licenses', () => {
    const mat = deriveContentKeyMaterial('ep-001', 'master_secret_32bytes_hex_string_test');
    expect(mat.kidHex).toHaveLength(32);
    expect(mat.keyHex).toHaveLength(32);

    const license = buildClearKeyLicense([mat.kidB64Url], 'ep-001', 'master_secret_32bytes_hex_string_test');
    expect(license.type).toBe('temporary');
    expect(license.keys).toHaveLength(1);
    expect(license.keys[0]).toEqual({ kty: 'oct', kid: mat.kidB64Url, k: mat.keyB64Url });
  });

  it('fails closed for commercial Widevine/FairPlay until vendor license URLs are provided', async () => {
    const caps = getDrmCapabilities({});
    expect(caps.clearkey.enabled).toBe(true);
    expect(caps.widevine.enabled).toBe(false);
    expect(caps.fairplay.enabled).toBe(false);

    await expect(
      proxyCommercialDrmLicense('WIDEVINE', Buffer.from('challenge'), 'ep-1', 'user-1', {})
    ).rejects.toThrow('WIDEVINE_NOT_CONFIGURED');

    const shakaArgs = buildShakaCencArgs({
      inputVideoPath: '/tmp/in.mp4',
      outputDir: '/tmp/out',
      keyIdHex: '00112233445566778899aabbccddeeff',
      keyHex: 'ffeeddccbbaa99887766554433221100',
      scheme: 'cenc',
    });
    expect(shakaArgs).toContain('--protection_scheme');
    expect(shakaArgs).toContain('cenc');
    expect(shakaArgs).toContain('--hls_master_playlist_output');
  });

  it('reports missing external credentials without ever leaking secret values', () => {
    const fakeEnv: NodeJS.ProcessEnv = {
      JWT_ACCESS_SECRET: 'super_secret_should_never_appear_in_output_123456',
      COOKIE_SECRET: 'another_secret_value_should_never_appear_123456',
      AES_MASTER_KEY_SECRET: 'aes_secret_value_should_never_appear_123456789',
      BYOS_ENCRYPTION_KEY: 'byos_secret_value_should_never_appear_12345678',
    };
    const report = checkProvidersReadiness(fakeEnv);
    const serialized = JSON.stringify(report);

    expect(serialized).not.toContain('super_secret_should_never_appear');
    expect(serialized).not.toContain('another_secret_value_should_never_appear');
    expect(report.overallReadyForProduction).toBe(false);
    expect(report.checks.find((c) => c.provider === 'CASHFREE_PG_V3')?.mode).toBe('NOT_CONFIGURED');
    expect(report.checks.find((c) => c.provider === 'SECURITY_SECRETS')?.mode).toBe('LIVE');
  });
});
