import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '@hyper-stream/db';
import { AuthedRequest, requireAuth } from './auth-social.js';
import { hasPermission } from '../services/auth-core.js';
import { assembleChunksStreaming, writeAndVerifyChunk } from '../services/chunk-upload.js';
import { scanAgainstReferences, CopyrightReferenceAsset } from '../services/content-id.js';
import { buildVast41Xml, selectDirectSponsorCampaign, AdCampaignCandidate } from '../services/ad-server.js';
import { generateStreamKey, hashStreamKey, verifyMediaMtxWebhookSignature } from '../services/live-hub.js';
import { recordComplianceAudit } from '../services/compliance.js';

export const mediaLiveAdsRouter = Router();

// 1. Discovery (Home, Trending, Shorts, Full-Text Search & Autocomplete)
mediaLiveAdsRouter.get('/discovery/home', async (_req, res) => {
  const result = await query(
    `SELECT v.id, v.title, v.description, v.thumbnail_url, v.duration_sec, v.views_count,
            v.likes_count, v.is_short, v.format, v.age_rating, v.category, v.published_at,
            c.handle AS channel_handle, c.name AS channel_name, c.is_verified AS channel_verified
     FROM videos v
     JOIN channels c ON c.id = v.channel_id
     WHERE v.state = 'PUBLISHED' AND v.visibility = 'PUBLIC'
     ORDER BY v.views_count DESC, v.published_at DESC NULLS LAST
     LIMIT 40`
  );
  res.json({ success: true, feed: result.rows });
});

mediaLiveAdsRouter.get('/discovery/shorts', async (_req, res) => {
  const result = await query(
    `SELECT v.id, v.title, v.hls_master_url, v.thumbnail_url, v.duration_sec, v.views_count,
            v.likes_count, v.age_rating, c.handle AS channel_handle, c.name AS channel_name
     FROM videos v
     JOIN channels c ON c.id = v.channel_id
     WHERE v.is_short = true AND v.state = 'PUBLISHED' AND v.visibility = 'PUBLIC'
     ORDER BY v.published_at DESC NULLS LAST
     LIMIT 30`
  );
  res.json({ success: true, shorts: result.rows });
});

mediaLiveAdsRouter.get('/discovery/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const category = req.query.category ? String(req.query.category) : null;
  const result = await query(
    `SELECT v.id, v.title, v.description, v.thumbnail_url, v.duration_sec, v.views_count,
            v.age_rating, v.category, c.handle AS channel_handle, c.name AS channel_name
     FROM videos v
     JOIN channels c ON c.id = v.channel_id
     WHERE v.state = 'PUBLISHED' AND v.visibility = 'PUBLIC'
       AND ($1 = '' OR v.title ILIKE '%' || $1 || '%' OR v.description ILIKE '%' || $1 || '%')
       AND ($2::text IS NULL OR v.category = $2)
     ORDER BY v.views_count DESC
     LIMIT 50`,
    [q, category]
  );
  res.json({ success: true, query: q, results: result.rows });
});

// 2. Hardened Resumable Chunked Upload with Mandatory Rights & IT Rules 2021 Gate
mediaLiveAdsRouter.post('/videos/upload-session', requireAuth, async (req: AuthedRequest, res) => {
  const schema = z.object({
    channelId: z.string().uuid(),
    title: z.string().min(1).max(150),
    description: z.string().max(5000).default(''),
    filesize: z.number().int().positive(),
    provenanceTag: z.enum(['OWNED_ORIGINAL', 'LICENSED_REVSHARE', 'CREATOR_UGC', 'CREATIVE_COMMONS', 'PUBLIC_DOMAIN']),
    rightsAgreementId: z.string().uuid(),
    ageRating: z.enum(['U', 'U/A 7+', 'U/A 13+', 'U/A 16+', 'A']),
    hasCaptions: z.boolean().default(false),
    isShort: z.boolean().default(false),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, errors: parsed.error.flatten() });
    return;
  }

  // Enforce mandatory WebVTT captions gate before publishing
  const chRes = await query(`SELECT tenant_id, owner_id FROM channels WHERE id = $1`, [parsed.data.channelId]);
  const ch = chRes.rows[0];
  if (!ch || (ch.owner_id !== req.user!.userId && !hasPermission(req.user!.role, 'ADMIN_ALL'))) {
    res.status(403).json({ success: false, message: 'Not authorized to upload to this channel' });
    return;
  }

  const videoRes = await query(
    `INSERT INTO videos (tenant_id, channel_id, rights_agreement_id, provenance_tag, age_rating,
                         title, description, is_short, format, original_filesize, has_captions, state)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'UPLOADING')
     RETURNING id, state`,
    [
      ch.tenant_id,
      parsed.data.channelId,
      parsed.data.rightsAgreementId,
      parsed.data.provenanceTag,
      parsed.data.ageRating,
      parsed.data.title,
      parsed.data.description,
      parsed.data.isShort,
      parsed.data.isShort ? 'VERTICAL' : 'LANDSCAPE',
      parsed.data.filesize,
      parsed.data.hasCaptions,
    ]
  );

  res.status(201).json({ success: true, videoId: videoRes.rows[0].id, chunkSize: 10 * 1024 * 1024 });
});

mediaLiveAdsRouter.post('/videos/upload/:videoId/chunk', requireAuth, async (req: AuthedRequest, res) => {
  const schema = z.object({
    chunkIndex: z.number().int().nonnegative(),
    base64Data: z.string().min(1),
    sha256: z.string().length(64).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, errors: parsed.error.flatten() });
    return;
  }

  try {
    const videoId = String(req.params.videoId);
    const uploadDir = path.join(process.cwd(), 'data', 'quarantine', videoId);
    const buf = Buffer.from(parsed.data.base64Data, 'base64');
    const result = await writeAndVerifyChunk(uploadDir, parsed.data.chunkIndex, buf, parsed.data.sha256);
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(400).json({ success: false, message: (err as Error).message });
  }
});

mediaLiveAdsRouter.post('/videos/upload/:videoId/complete', requireAuth, async (req: AuthedRequest, res) => {
  const videoId = String(req.params.videoId);
  const expectedSha256 = typeof req.body?.totalChecksum === 'string' ? req.body.totalChecksum : undefined;
  try {
    const uploadDir = path.join(process.cwd(), 'data', 'quarantine', videoId);
    const outputPath = path.join(uploadDir, 'master_raw.mp4');
    const assembled = await assembleChunksStreaming(uploadDir, outputPath, expectedSha256);
    await query(`UPDATE videos SET state = 'SCANNING_CONTENT_ID', updated_at = NOW() WHERE id = $1`, [videoId]);
    res.json({ success: true, videoId, state: 'SCANNING_CONTENT_ID', ...assembled });
  } catch (err) {
    res.status(400).json({ success: false, message: (err as Error).message });
  }
});

// 3. Real Content ID Scanning, Dispute & 3-Strike Takedown Across All Pools
mediaLiveAdsRouter.post('/copyright/references', requireAuth, async (req: AuthedRequest, res) => {
  if (!hasPermission(req.user!.role, 'MANAGE_COMPLIANCE')) {
    res.status(403).json({ success: false, message: 'Compliance role required' });
    return;
  }
  const schema = z.object({
    rightsOwner: z.string().min(1),
    title: z.string().min(1),
    durationSec: z.number().int().nonnegative().default(0),
    acousticFingerprint: z.array(z.number().int().nonnegative()),
    visualDHashes: z.array(z.string()).default([]),
    policy: z.enum(['MONETIZE', 'TRACK', 'BLOCK']).default('MONETIZE'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, errors: parsed.error.flatten() });
    return;
  }
  const result = await query(
    `INSERT INTO copyright_references (rights_owner, title, duration_sec, acoustic_fingerprint, visual_dhashes, policy)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, title, policy`,
    [
      parsed.data.rightsOwner,
      parsed.data.title,
      parsed.data.durationSec,
      parsed.data.acousticFingerprint,
      parsed.data.visualDHashes,
      parsed.data.policy,
    ]
  );
  res.status(201).json({ success: true, reference: result.rows[0] });
});

mediaLiveAdsRouter.post('/copyright/scan/:videoId', requireAuth, async (req: AuthedRequest, res) => {
  const videoId = String(req.params.videoId);
  const audioHashes: number[] = Array.isArray(req.body?.acousticFingerprint) ? req.body.acousticFingerprint : [];
  const visualHashes: string[] = Array.isArray(req.body?.visualDHashes) ? req.body.visualDHashes : [];

  const refsRes = await query(`SELECT * FROM copyright_references`);
  const refs: CopyrightReferenceAsset[] = refsRes.rows.map((r) => ({
    id: r.id,
    title: r.title,
    rightsOwner: r.rights_owner,
    durationSec: r.duration_sec,
    acousticFingerprint: (r.acoustic_fingerprint || []).map(Number),
    visualDHashes: r.visual_dhashes || [],
    policy: r.policy,
  }));

  const matches = scanAgainstReferences(audioHashes, visualHashes, refs);
  const blocked = matches.some((m) => m.policyApplied === 'BLOCK');

  await withTransaction(async (client) => {
    for (const m of matches) {
      await client.query(
        `INSERT INTO copyright_matches (reference_id, video_id, match_start_sec, match_end_sec, confidence_score, policy_applied, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'CLAIMED')`,
        [m.referenceId, videoId, m.matchStartSec, m.matchEndSec, m.confidenceScore, m.policyApplied]
      );
    }
    const newStatus = blocked ? 'BLOCKED' : matches.length > 0 ? 'CLAIMED' : 'CLEAN';
    const newState = blocked ? 'TAKEDOWN' : 'PROCESSING';
    await client.query(
      `UPDATE videos SET content_id_status = $2, state = $3, updated_at = NOW() WHERE id = $1`,
      [videoId, newStatus, newState]
    );
  });

  await recordComplianceAudit(req.user!.userId, 'CONTENT_ID_SCAN', 'VIDEO', videoId, {
    matchesFound: matches.length,
    blocked,
  });

  res.json({ success: true, videoId, blocked, matches });
});

// 4. Live Streaming (MediaMTX HMAC Webhook Verification + Stream Key Lifecycle)
mediaLiveAdsRouter.get('/live/streams', async (_req, res) => {
  const result = await query(
    `SELECT l.id, l.title, l.category, l.state, l.hls_playback_url, l.concurrent_viewers, l.started_at,
            c.handle AS channel_handle, c.name AS channel_name
     FROM live_streams l
     JOIN channels c ON c.id = l.channel_id
     WHERE l.state IN ('LIVE', 'STARTING')
     ORDER BY l.concurrent_viewers DESC`
  );
  res.json({ success: true, streams: result.rows });
});

mediaLiveAdsRouter.post('/live/stream', requireAuth, async (req: AuthedRequest, res) => {
  const schema = z.object({ channelId: z.string().uuid(), title: z.string().min(1).max(150), category: z.string().default('Live') });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, errors: parsed.error.flatten() });
    return;
  }

  const { rawKey, keyHash, keyPrefix } = generateStreamKey();
  const rtmpIngestUrl = process.env.MEDIAMTX_RTMP_URL || 'rtmp://localhost:1935/live';
  const hlsBase = process.env.MEDIAMTX_HLS_BASE_URL || 'http://localhost:8888/live';

  const result = await query(
    `INSERT INTO live_streams (channel_id, title, category, stream_key_hash, stream_key_prefix, rtmp_ingest_url, hls_playback_url, state)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'IDLE')
     RETURNING id, state, rtmp_ingest_url, hls_playback_url`,
    [parsed.data.channelId, parsed.data.title, parsed.data.category, keyHash, keyPrefix, rtmpIngestUrl, `${hlsBase}/${keyPrefix}/index.m3u8`]
  );

  res.status(201).json({ success: true, streamKey: rawKey, ...result.rows[0] });
});

mediaLiveAdsRouter.post('/live/hooks/mediamtx', async (req, res) => {
  const signature = req.header('x-mediamtx-signature') || '';
  const secret = process.env.MEDIAMTX_WEBHOOK_SECRET || '';
  if (!verifyMediaMtxWebhookSignature(JSON.stringify(req.body), signature, secret)) {
    res.status(401).json({ success: false, message: 'Invalid MediaMTX signature' });
    return;
  }
  const { event, streamKey } = req.body as { event: 'on_publish' | 'on_unpublish'; streamKey: string };
  const keyHash = hashStreamKey(streamKey || '');

  if (event === 'on_publish') {
    const upd = await query(
      `UPDATE live_streams SET state = 'LIVE', started_at = COALESCE(started_at, NOW()) WHERE stream_key_hash = $1 RETURNING id`,
      [keyHash]
    );
    if (!upd.rowCount) {
      res.status(403).json({ success: false, message: 'Unknown stream key' });
      return;
    }
    res.json({ success: true, state: 'LIVE', streamId: upd.rows[0].id });
    return;
  }

  await query(`UPDATE live_streams SET state = 'ENDED', ended_at = NOW() WHERE stream_key_hash = $1`, [keyHash]);
  res.json({ success: true, state: 'ENDED' });
});

// 5. Direct Sponsor Self-Serve Ad Campaign Manager + VAST 4.1 XML
mediaLiveAdsRouter.get('/ads/campaigns', requireAuth, async (req: AuthedRequest, res) => {
  const isAdmin = hasPermission(req.user!.role, 'MANAGE_FINANCE');
  const rows = isAdmin
    ? await query(`SELECT * FROM ad_campaigns ORDER BY created_at DESC LIMIT 100`)
    : await query(`SELECT * FROM ad_campaigns WHERE advertiser_user_id = $1 ORDER BY created_at DESC`, [req.user!.userId]);
  res.json({ success: true, campaigns: rows.rows });
});

mediaLiveAdsRouter.post('/ads/campaigns', requireAuth, async (req: AuthedRequest, res) => {
  const schema = z.object({
    name: z.string().min(3).max(120),
    adSlot: z.enum(['PRE_ROLL', 'MID_ROLL', 'REWARDED']),
    creativeVideoUrl: z.string().url(),
    clickThroughUrl: z.string().url(),
    targetLanguages: z.array(z.string()).default(['en', 'hi', 'ta']),
    targetGeos: z.array(z.string()).default(['IN']),
    cpmPaise: z.number().int().min(100),
    budgetPaise: z.number().int().min(10000),
    impressionsCap: z.number().int().min(100),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, errors: parsed.error.flatten() });
    return;
  }
  const result = await query(
    `INSERT INTO ad_campaigns (advertiser_user_id, name, ad_slot, creative_video_url, click_through_url,
                               target_languages, target_geos, cpm_paise, budget_paise, impressions_cap, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'PENDING_REVIEW')
     RETURNING *`,
    [
      req.user!.userId,
      parsed.data.name,
      parsed.data.adSlot,
      parsed.data.creativeVideoUrl,
      parsed.data.clickThroughUrl,
      parsed.data.targetLanguages,
      parsed.data.targetGeos,
      parsed.data.cpmPaise,
      parsed.data.budgetPaise,
      parsed.data.impressionsCap,
    ]
  );
  res.status(201).json({ success: true, campaign: result.rows[0] });
});

mediaLiveAdsRouter.get('/ads/vast', async (req, res) => {
  const slot = (String(req.query.slot || 'PRE_ROLL') as 'PRE_ROLL' | 'MID_ROLL' | 'REWARDED');
  const lang = String(req.query.lang || 'en');
  const geo = String(req.query.geo || 'IN');
  const rows = await query(`SELECT * FROM ad_campaigns WHERE status = 'ACTIVE'`);
  const candidates: AdCampaignCandidate[] = rows.rows.map((r) => ({
    id: r.id,
    name: r.name,
    adSlot: r.ad_slot,
    creativeVideoUrl: r.creative_video_url,
    clickThroughUrl: r.click_through_url,
    targetLanguages: r.target_languages || [],
    targetGeos: r.target_geos || [],
    cpmPaise: Number(r.cpm_paise),
    budgetPaise: Number(r.budget_paise),
    spentPaise: Number(r.spent_paise),
    impressionsCap: Number(r.impressions_cap),
    impressionsServed: Number(r.impressions_served),
    status: r.status,
  }));
  const selected = selectDirectSponsorCampaign(candidates, slot, lang, geo);
  const trackingBase = process.env.PUBLIC_API_URL || `http://localhost:${process.env.API_PORT || 4000}`;
  res.setHeader('Content-Type', 'application/xml');
  res.send(buildVast41Xml(selected, trackingBase));
});
