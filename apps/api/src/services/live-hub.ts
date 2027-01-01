import crypto from 'node:crypto';

export function verifyMediaMtxWebhookSignature(
  rawBody: string,
  signature: string,
  secret: string
): boolean {
  if (!rawBody || !signature || !secret) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

export function hashStreamKey(rawStreamKey: string): string {
  return crypto.createHash('sha256').update(rawStreamKey).digest('hex');
}

export function generateStreamKey(): { rawKey: string; keyHash: string; keyPrefix: string } {
  const rawKey = `hs_live_${crypto.randomBytes(24).toString('base64url')}`;
  return {
    rawKey,
    keyHash: hashStreamKey(rawKey),
    keyPrefix: rawKey.slice(0, 14),
  };
}
