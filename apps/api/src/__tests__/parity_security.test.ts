import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { describe, it, expect } from 'vitest';
import {
  generateOpaqueToken,
  hashPassword,
  hashPin,
  hasPermission,
  signAccessToken,
  verifyAccessToken,
  verifyPassword,
  verifyPin,
} from '../services/auth-core.js';
import { extractSpectralHashes, scanAgainstReferences } from '../services/content-id.js';
import {
  assembleChunksStreaming,
  sortChunkFilenamesNumerically,
  writeAndVerifyChunk,
} from '../services/chunk-upload.js';
import { exportAuditRowsToCsv, generatePartnerInvoice } from '../services/invoices.js';
import { buildVast41Xml, selectDirectSponsorCampaign } from '../services/ad-server.js';
import { generateStreamKey, verifyMediaMtxWebhookSignature } from '../services/live-hub.js';

describe('VIONEX + HYPER STREAM Hardened Parity & Security Suite', () => {
  it('hashes passwords & 4-digit PINs with scrypt, CSPRNG tokens, and enforces RBAC', () => {
    const pwHash = hashPassword('StrongPass!2026');
    expect(pwHash.startsWith('scrypt$')).toBe(true);
    expect(verifyPassword('StrongPass!2026', pwHash)).toBe(true);
    expect(verifyPassword('WrongPass', pwHash)).toBe(false);

    const pinHash = hashPin('4829');
    expect(verifyPin('4829', pinHash)).toBe(true);
    expect(verifyPin('0000', pinHash)).toBe(false);
    expect(() => hashPin('12')).toThrow();

    expect(generateOpaqueToken(32).length).toBeGreaterThanOrEqual(40);
    expect(hasPermission('USER', 'MANAGE_COMPLIANCE')).toBe(false);
    expect(hasPermission('COMPLIANCE_OFFICER', 'MANAGE_COMPLIANCE')).toBe(true);
    expect(hasPermission('CREATOR', 'UPLOAD_VIDEO')).toBe(true);
    expect(hasPermission('SUPER_ADMIN', 'MANAGE_STORAGE')).toBe(true);

    const tok = signAccessToken({ userId: 'u1', email: 'a@b.in', role: 'USER', sessionId: 's1' });
    expect(verifyAccessToken(tok)?.userId).toBe('u1');
    expect(verifyAccessToken('invalid.jwt.token')).toBeNull();
  });

  it('runs real Content ID Hamming-distance matching with dynamic timestamps & scores', () => {
    const sourceAudio = Buffer.from('HYPER_ORIGINAL_AUDIO_SLICE_01_02_03_04_05_06_07_08');
    const queryHashes = extractSpectralHashes(sourceAudio, 8);
    const refHashes = queryHashes.slice(2, 6); // exact match on windows 2..5 (10s..30s)

    const matches = scanAgainstReferences(
      queryHashes,
      [],
      [
        {
          id: 'ref-1',
          title: 'Licensed Score Track',
          rightsOwner: 'HYPER Audio Archive',
          durationSec: 120,
          acousticFingerprint: refHashes,
          visualDHashes: [],
          policy: 'BLOCK',
          windowSec: 5,
        },
      ]
    );

    expect(matches).toHaveLength(1);
    expect(matches[0].matchStartSec).toBe(10);
    expect(matches[0].matchEndSec).toBe(30);
    expect(matches[0].confidenceScore).toBe(1);
    expect(matches[0].policyApplied).toBe('BLOCK');
  });

  it('sorts chunk_10 after chunk_2 numerically, validates SHA-256, streams assembly & cleans chunks', async () => {
    expect(sortChunkFilenamesNumerically(['chunk_10.part', 'chunk_2.part', 'chunk_0.part', 'noise.txt'])).toEqual([
      'chunk_0.part',
      'chunk_2.part',
      'chunk_10.part',
    ]);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-chunks-'));
    try {
      const part0 = Buffer.from('AAAA');
      const part2 = Buffer.from('BBBB');
      const part10 = Buffer.from('CCCC');
      const hash0 = crypto.createHash('sha256').update(part0).digest('hex');

      await writeAndVerifyChunk(tmpDir, 10, part10);
      await writeAndVerifyChunk(tmpDir, 0, part0, hash0);
      await writeAndVerifyChunk(tmpDir, 2, part2);

      const expectedTotal = crypto
        .createHash('sha256')
        .update(Buffer.concat([part0, part2, part10]))
        .digest('hex');

      const outFile = path.join(tmpDir, 'master.mp4');
      const res = await assembleChunksStreaming(tmpDir, outFile, expectedTotal);

      expect(res.partsAssembled).toBe(3);
      expect(res.totalBytes).toBe(12);
      expect(fs.readFileSync(outFile, 'utf8')).toBe('AAAABBBBCCCC');
      expect(fs.readdirSync(tmpDir).filter((f) => f.endsWith('.part'))).toHaveLength(0);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('calculates GST/TDS creator invoices with +5% BYOS bonus and escapes CSV safely', () => {
    const inv = generatePartnerInvoice({
      partnerId: 'partner-abcdef12',
      partnerLegalName: 'Indie Studio Pvt Ltd',
      periodMonth: '2026-12',
      avodSharePaise: 50000,
      svodPoolSharePaise: 30000,
      tvodSharePaise: 20000,
      usesByosStorage: true,
      gstRegistered: true,
      gstin: '33ABCDE1234F1Z5',
    });

    expect(inv.baseGrossPaise).toBe(100000);
    expect(inv.byosBonusPaise).toBe(5000); // +5%
    expect(inv.totalGrossPaise).toBe(105000);
    expect(inv.gstPaise).toBe(18900); // 18%
    expect(inv.tdsPaise).toBe(10500); // 10%
    expect(inv.netPayablePaise).toBe(113400);

    const csv = exportAuditRowsToCsv(['id', 'note'], [{ id: '1', note: 'hello, "world"' }]);
    expect(csv).toBe('id,note\n1,"hello, ""world"""');
  });

  it('selects highest-CPM direct sponsor campaign within budget cap & generates VAST 4.1 XML', () => {
    const selected = selectDirectSponsorCampaign(
      [
        {
          id: 'ad-low',
          name: 'Low CPM',
          adSlot: 'PRE_ROLL',
          creativeVideoUrl: 'https://cdn.hyperstream.in/ad1.mp4',
          clickThroughUrl: 'https://example.com/1',
          targetLanguages: ['ta'],
          targetGeos: ['IN'],
          cpmPaise: 8000,
          budgetPaise: 50000,
          spentPaise: 0,
          impressionsCap: 10000,
          impressionsServed: 0,
          status: 'ACTIVE',
        },
        {
          id: 'ad-high',
          name: 'Tamil Brand Launch & Special',
          adSlot: 'PRE_ROLL',
          creativeVideoUrl: 'https://cdn.hyperstream.in/ad2.mp4',
          clickThroughUrl: 'https://example.com/2',
          targetLanguages: ['ta'],
          targetGeos: ['IN'],
          cpmPaise: 15000,
          budgetPaise: 50000,
          spentPaise: 10000,
          impressionsCap: 10000,
          impressionsServed: 500,
          status: 'ACTIVE',
        },
      ],
      'PRE_ROLL',
      'ta',
      'IN'
    );

    expect(selected?.id).toBe('ad-high');
    const xml = buildVast41Xml(selected, 'https://api.hyperstream.in');
    expect(xml).toContain('<VAST version="4.1">');
    expect(xml).toContain('Tamil Brand Launch &amp; Special');
  });

  it('verifies MediaMTX HMAC webhooks and generates CSPRNG stream keys', () => {
    const sk = generateStreamKey();
    expect(sk.rawKey.startsWith('hs_live_')).toBe(true);
    expect(sk.keyHash).toHaveLength(64);

    const secret = 'mediamtx_test_secret';
    const body = JSON.stringify({ event: 'on_publish', streamKey: sk.rawKey });
    const sig = crypto.createHmac('sha256', secret).update(body).digest('hex');

    expect(verifyMediaMtxWebhookSignature(body, sig, secret)).toBe(true);
    expect(verifyMediaMtxWebhookSignature(body, 'deadbeef', secret)).toBe(false);
  });
});
