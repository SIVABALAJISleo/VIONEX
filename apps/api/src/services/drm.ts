import crypto from 'node:crypto';

export interface ClearKeyJwk {
  kty: 'oct';
  kid: string;
  k: string;
}

export interface ClearKeyLicenseResponse {
  keys: ClearKeyJwk[];
  type: 'temporary';
}

export type DrmSystem = 'CLEARKEY' | 'WIDEVINE' | 'FAIRPLAY' | 'PLAYREADY';

function toBase64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Derives deterministic 128-bit content key & keyId for W3C EME ClearKey / AES-128 CENC
 * from the server's master secret (₹0 license cost, works natively in modern browsers).
 */
export function deriveContentKeyMaterial(
  assetKeyId: string,
  masterSecret: string
): { kidHex: string; keyHex: string; kidB64Url: string; keyB64Url: string } {
  const kidBuf = crypto.createHmac('sha256', masterSecret).update(`kid:${assetKeyId}`).digest().subarray(0, 16);
  const keyBuf = crypto.createHmac('sha256', masterSecret).update(`key:${assetKeyId}`).digest().subarray(0, 16);
  return {
    kidHex: kidBuf.toString('hex'),
    keyHex: keyBuf.toString('hex'),
    kidB64Url: toBase64Url(kidBuf),
    keyB64Url: toBase64Url(keyBuf),
  };
}

export function buildClearKeyLicense(
  requestedKidsB64Url: string[],
  assetKeyId: string,
  masterSecret: string
): ClearKeyLicenseResponse {
  const derived = deriveContentKeyMaterial(assetKeyId, masterSecret);
  const kidList = requestedKidsB64Url.length > 0 ? requestedKidsB64Url : [derived.kidB64Url];
  return {
    type: 'temporary',
    keys: kidList.map((kid) => ({
      kty: 'oct',
      kid,
      k: derived.keyB64Url,
    })),
  };
}

export function getDrmCapabilities(env: NodeJS.ProcessEnv = process.env) {
  return {
    clearkey: { enabled: true, mode: 'NATIVE_SELF_HOSTED', cost: 'FREE' },
    widevine: {
      enabled: Boolean(env.DRM_WIDEVINE_LICENSE_URL && env.DRM_VENDOR_AUTH_TOKEN),
      mode: env.DRM_WIDEVINE_LICENSE_URL ? 'PROXY_CONFIGURED' : 'AWAITING_VENDOR_LICENSE_URL',
      systemId: 'com.widevine.alpha',
    },
    fairplay: {
      enabled: Boolean(env.DRM_FAIRPLAY_LICENSE_URL && env.DRM_FAIRPLAY_CERT_URL),
      mode: env.DRM_FAIRPLAY_LICENSE_URL ? 'PROXY_CONFIGURED' : 'AWAITING_VENDOR_CERT_AND_URL',
      systemId: 'com.apple.fps.1_0',
    },
    playready: {
      enabled: Boolean(env.DRM_PLAYREADY_LICENSE_URL && env.DRM_VENDOR_AUTH_TOKEN),
      mode: env.DRM_PLAYREADY_LICENSE_URL ? 'PROXY_CONFIGURED' : 'AWAITING_VENDOR_LICENSE_URL',
      systemId: 'com.microsoft.playready',
    },
  };
}

export async function proxyCommercialDrmLicense(
  system: 'WIDEVINE' | 'FAIRPLAY' | 'PLAYREADY',
  challengePayload: Buffer,
  contentId: string,
  userId: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<{ status: number; body: Buffer; contentType: string }> {
  const urlMap = {
    WIDEVINE: env.DRM_WIDEVINE_LICENSE_URL,
    FAIRPLAY: env.DRM_FAIRPLAY_LICENSE_URL,
    PLAYREADY: env.DRM_PLAYREADY_LICENSE_URL,
  };
  const licenseUrl = urlMap[system];
  if (!licenseUrl || !env.DRM_VENDOR_AUTH_TOKEN) {
    throw new Error(`${system}_NOT_CONFIGURED: Supply DRM_${system}_LICENSE_URL and DRM_VENDOR_AUTH_TOKEN to activate commercial studio DRM.`);
  }

  const upstream = await fetch(licenseUrl, {
    method: 'POST',
    headers: {
      'Content-Type': system === 'PLAYREADY' ? 'text/xml; charset=utf-8' : 'application/octet-stream',
      Authorization: `Bearer ${env.DRM_VENDOR_AUTH_TOKEN}`,
      'X-Hyper-Content-Id': contentId,
      'X-Hyper-User-Id': userId,
    },
    body: new Uint8Array(challengePayload),
  });

  const arrayBuf = await upstream.arrayBuffer();
  return {
    status: upstream.status,
    body: Buffer.from(arrayBuf),
    contentType: upstream.headers.get('content-type') || 'application/octet-stream',
  };
}
