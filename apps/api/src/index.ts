import http from 'node:http';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { WebSocketServer, WebSocket } from 'ws';
import { query } from '@hyper-stream/db';
import { b2bRouter } from './routes/b2b.js';
import { streamingRouter } from './routes/streaming.js';
import { authSocialRouter } from './routes/auth-social.js';
import { mediaLiveAdsRouter } from './routes/media-live-ads.js';
import { vaultFinopsGrowthRouter } from './routes/vault-finops-growth.js';
import { drmRouter } from './routes/drm.js';
import { checkProvidersReadiness } from './services/provider-health.js';
import {
  verifyCashfreeWebhookSignature,
  handleCashfreeSubscriptionWebhook,
} from './services/cashfree.js';
import { computeGrievanceSla } from './services/compliance.js';

export const app = express();

app.use(helmet());
app.use(
  cors({
    origin: process.env.CORS_ORIGIN || 'http://localhost:3000',
    credentials: true,
  })
);
app.use(express.json({ limit: '20mb' }));

app.get('/health', async (_req, res) => {
  try {
    await query('SELECT 1');
    res.json({ status: 'ok', service: 'hyper-stream-unified-api', version: '2.0.0', timestamp: new Date().toISOString() });
  } catch (err) {
    res.status(500).json({ status: 'error', error: (err as Error).message });
  }
});

app.get('/api/v1/catalog', async (_req, res) => {
  const result = await query(
    `SELECT id, slug, title, synopsis, type, format, age_rating, language, genres, access_tier, coin_cost, poster_url
     FROM titles
     WHERE status = 'PUBLISHED'
     ORDER BY published_at DESC NULLS LAST
     LIMIT 50`
  );
  res.json({ titles: result.rows });
});

app.post('/api/v1/grievances', async (req, res) => {
  const { complainantInfo, targetTitleId, category, description } = req.body;
  const { resolutionDueAt } = computeGrievanceSla();
  const ticketNo = `GRV-${Date.now()}`;
  const result = await query(
    `INSERT INTO grievances (ticket_no, complainant_info, target_title_id, category, description, acknowledged_at, due_at, status)
     VALUES ($1, $2, $3, $4, $5, NOW(), $6, 'ACKNOWLEDGED')
     RETURNING id, ticket_no, due_at, status`,
    [ticketNo, JSON.stringify(complainantInfo || {}), targetTitleId || null, category || 'OTHER', description || '', resolutionDueAt]
  );
  res.status(201).json(result.rows[0]);
});

app.post('/api/v1/webhooks/cashfree', async (req, res) => {
  const signature = req.header('x-webhook-signature') || '';
  const timestamp = req.header('x-webhook-timestamp') || '';
  const secret = process.env.CASHFREE_WEBHOOK_SECRET || '';
  const rawBody = JSON.stringify(req.body);

  if (!verifyCashfreeWebhookSignature(rawBody, timestamp, signature, secret)) {
    res.status(401).json({ error: 'Invalid webhook signature' });
    return;
  }

  await handleCashfreeSubscriptionWebhook(req.body);
  res.json({ received: true });
});

app.use('/api/v1/b2b', b2bRouter);
app.use('/api/v1/streaming', streamingRouter);
app.use('/api/v1/drm', drmRouter);
app.get('/api/v1/ops/readiness', (_req, res) => {
  res.json({ success: true, ...checkProvidersReadiness() });
});
app.use('/api/v1', authSocialRouter);
app.use('/api/v1', mediaLiveAdsRouter);
app.use('/api/v1', vaultFinopsGrowthRouter);

// WebSocket Live Chat Room Hub (supports SuperChat Coins & concurrent viewer counts)
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws/live-chat' });
const rooms = new Map<string, Set<WebSocket>>();

wss.on('connection', (socket, req) => {
  const url = new URL(req.url || '/ws/live-chat', 'http://localhost');
  const streamId = url.searchParams.get('streamId') || 'global';
  if (!rooms.has(streamId)) rooms.set(streamId, new Set());
  const room = rooms.get(streamId)!;
  room.add(socket);

  const broadcast = (payload: Record<string, unknown>) => {
    const serialized = JSON.stringify(payload);
    for (const client of room) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(serialized);
      }
    }
  };

  broadcast({ type: 'VIEWER_COUNT', streamId, count: room.size });

  socket.on('message', async (raw) => {
    try {
      const msg = JSON.parse(raw.toString());
      const content = String(msg.content || '').slice(0, 500).trim();
      if (!content) return;
      const superchatCoins = Math.max(0, Math.floor(Number(msg.superchatCoins || 0)));
      const event = {
        type: superchatCoins > 0 ? 'SUPERCHAT' : 'CHAT_MESSAGE',
        streamId,
        senderName: String(msg.senderName || 'Viewer').slice(0, 60),
        content,
        superchatCoins,
        timestamp: new Date().toISOString(),
      };
      broadcast(event);
      await query(
        `INSERT INTO live_chat_messages (live_stream_id, sender_id, sender_name, content, superchat_coins)
         VALUES ($1, $2, $3, $4, $5)`,
        [streamId, String(msg.senderId || 'anon'), event.senderName, content, superchatCoins]
      ).catch(() => {});
    } catch {
      // Ignore malformed client frames
    }
  });

  socket.on('close', () => {
    room.delete(socket);
    if (room.size === 0) rooms.delete(streamId);
    else broadcast({ type: 'VIEWER_COUNT', streamId, count: room.size });
  });
});

const port = Number(process.env.API_PORT || 4000);
if (process.env.NODE_ENV !== 'test') {
  server.listen(port, () => {
    console.log(`[API] HYPER STREAM Unified API + WebSocket Chat listening on port ${port}`);
  });
}
