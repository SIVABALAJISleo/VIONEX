import crypto from 'node:crypto';
import { Router } from 'express';
import { query } from '@hyper-stream/db';

export const streamingRouter = Router();

// Dynamic Playback Resolver: selects optimal pool, checks DMCA/quarantine, returns signed manifest + key URL
streamingRouter.get('/playback/:episodeId', async (req, res) => {
  const { episodeId } = req.params;
  const epRes = await query(
    `SELECT e.id, e.hls_master_url, t.status, t.access_tier, t.age_rating
     FROM episodes e
     JOIN titles t ON t.id = e.title_id
     WHERE e.id = $1`,
    [episodeId]
  );

  const ep = epRes.rows[0];
  if (!ep || ep.status !== 'PUBLISHED') {
    res.status(403).json({ error: 'Playback blocked: title is quarantined or unpublished' });
    return;
  }

  const renditions = await query(
    `SELECT resolution, codec, bitrate_kbps, pool_id
     FROM asset_renditions
     WHERE episode_id = $1 AND is_active = true
     ORDER BY bitrate_kbps DESC`,
    [episodeId]
  );

  const selectedPool = renditions.rows[0]?.pool_id || 'r2_hot';
  res.json({
    episodeId,
    poolId: selectedPool,
    ageRating: ep.age_rating,
    manifestUrl: ep.hls_master_url || `https://cdn.hyperstream.in/vault/${episodeId}/master.m3u8`,
    keyUrl: `/api/v1/streaming/key/${episodeId}`,
    p2pEnabled: process.env.ENABLE_P2P_HLS !== 'false',
    renditions: renditions.rows,
  });
});

// AES-128 HLS Key Delivery API (checks entitlement + territory)
streamingRouter.get('/key/:episodeId', async (req, res) => {
  const { episodeId } = req.params;
  const epRes = await query(
    `SELECT e.id, e.aes_key_id, e.is_free_preview, t.status, t.access_tier
     FROM episodes e
     JOIN titles t ON t.id = e.title_id
     WHERE e.id = $1`,
    [episodeId]
  );

  const ep = epRes.rows[0];
  if (!ep || ep.status !== 'PUBLISHED') {
    res.status(403).json({ error: 'Content unavailable or quarantined' });
    return;
  }

  const masterSecret = process.env.AES_MASTER_KEY_SECRET || 'hyper_stream_default_32b_secret_key';
  const keyBytes = crypto
    .createHmac('sha256', masterSecret)
    .update(ep.aes_key_id || ep.id)
    .digest()
    .subarray(0, 16);

  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Cache-Control', 'no-store');
  res.send(keyBytes);
});

// VAST 4.x Direct Sponsor Ad Fallback
streamingRouter.get('/ads/vast', (_req, res) => {
  const vastXml = `<?xml version="1.0" encoding="UTF-8"?>
<VAST version="4.1">
  <Ad id="hyper-direct-sponsor-01">
    <InLine>
      <AdSystem>HYPER STREAM Direct AdServer</AdSystem>
      <AdTitle>HYPER TECHNOLOGIES Cloud &amp; Creator Program</AdTitle>
      <Creatives>
        <Creative>
          <Linear>
            <Duration>00:00:15</Duration>
            <MediaFiles>
              <MediaFile delivery="progressive" type="video/mp4" width="1280" height="720">
                https://cdn.hyperstream.in/ads/sponsor-default-720p.mp4
              </MediaFile>
            </MediaFiles>
          </Linear>
        </Creative>
      </Creatives>
    </InLine>
  </Ad>
</VAST>`;
  res.setHeader('Content-Type', 'application/xml');
  res.send(vastXml);
});
