import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '@hyper-stream/db';
import {
  generateOpaqueToken,
  hashPassword,
  hashPin,
  isOwnerOrAdmin,
  sha256Hex,
  signAccessToken,
  verifyAccessToken,
  verifyPassword,
  verifyPin,
} from '../services/auth-core.js';

export interface AuthedRequest extends Request {
  user?: { userId: string; email: string; role: string; sessionId: string };
}

// In-memory revoked session fallback set for zero-downtime revocation even before Redis lookup
const revokedSessions = new Set<string>();

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.header('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) {
    res.status(401).json({ success: false, code: 'UNAUTHORIZED', message: 'Missing bearer token' });
    return;
  }
  const payload = verifyAccessToken(token);
  if (!payload || revokedSessions.has(payload.sessionId)) {
    res.status(401).json({ success: false, code: 'INVALID_TOKEN', message: 'Session expired or revoked' });
    return;
  }
  req.user = payload;
  next();
}

export const authSocialRouter = Router();

const registerSchema = z.object({
  email: z.string().email(),
  username: z.string().min(3).max(32).regex(/^[a-zA-Z0-9_]+$/),
  displayName: z.string().min(1).max(60),
  password: z.string().min(8).max(128),
  referralCode: z.string().optional(),
});

const loginSchema = z.object({
  emailOrUsername: z.string().min(1),
  password: z.string().min(1),
});

authSocialRouter.post('/auth/register', async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, errors: parsed.error.flatten() });
    return;
  }

  try {
    const data = await withTransaction(async (client) => {
      const tenantRes = await client.query(`SELECT id FROM tenants WHERE slug = 'hyper-stream' LIMIT 1`);
      const tenantId = tenantRes.rows[0]?.id;
      if (!tenantId) throw new Error('Default tenant not initialized. Run db:seed.');

      const passwordHash = hashPassword(parsed.data.password);
      const refCode = `HS${generateOpaqueToken(5).replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 8)}`;

      let referredById: string | null = null;
      if (parsed.data.referralCode) {
        const r = await client.query(`SELECT id FROM users WHERE referral_code = $1`, [parsed.data.referralCode]);
        referredById = r.rows[0]?.id || null;
      }

      const userRes = await client.query(
        `INSERT INTO users (tenant_id, email, password_hash, role, referral_code, referred_by_user_id)
         VALUES ($1, $2, $3, 'USER', $4, $5)
         RETURNING id, email, role, referral_code`,
        [tenantId, parsed.data.email.toLowerCase(), passwordHash, refCode, referredById]
      );
      const user = userRes.rows[0];

      await client.query(
        `INSERT INTO user_profiles (user_id, name, is_kids_mode) VALUES ($1, $2, false)`,
        [user.id, parsed.data.displayName]
      );

      await client.query(
        `INSERT INTO coin_wallets (user_id, balance_coins) VALUES ($1, 10) ON CONFLICT DO NOTHING`,
        [user.id]
      );

      const channelRes = await client.query(
        `INSERT INTO channels (tenant_id, owner_id, handle, name)
         VALUES ($1, $2, $3, $4)
         RETURNING id, handle, name`,
        [tenantId, user.id, parsed.data.username.toLowerCase(), parsed.data.displayName]
      );

      const sessionId = sha256Hex(generateOpaqueToken(32));
      const token = signAccessToken({ userId: user.id, email: user.email, role: user.role, sessionId });

      return { user, channel: channelRes.rows[0], token, sessionId };
    });

    res.status(201).json({ success: true, ...data });
  } catch (err) {
    res.status(409).json({ success: false, message: (err as Error).message });
  }
});

authSocialRouter.post('/auth/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, errors: parsed.error.flatten() });
    return;
  }

  const lookup = parsed.data.emailOrUsername.toLowerCase();
  const userRes = await query(
    `SELECT u.id, u.email, u.password_hash, u.role
     FROM users u
     LEFT JOIN channels c ON c.owner_id = u.id
     WHERE LOWER(u.email) = $1 OR LOWER(c.handle) = $1
     LIMIT 1`,
    [lookup]
  );

  const user = userRes.rows[0];
  if (!user || !verifyPassword(parsed.data.password, user.password_hash)) {
    res.status(401).json({ success: false, code: 'INVALID_CREDENTIALS', message: 'Invalid login credentials' });
    return;
  }

  const sessionId = sha256Hex(generateOpaqueToken(32));
  const token = signAccessToken({ userId: user.id, email: user.email, role: user.role, sessionId });
  res.json({ success: true, token, user: { id: user.id, email: user.email, role: user.role } });
});

authSocialRouter.post('/auth/logout', requireAuth, (req: AuthedRequest, res) => {
  if (req.user?.sessionId) {
    revokedSessions.add(req.user.sessionId);
  }
  res.clearCookie('vionex_session');
  res.json({ success: true, revoked: true });
});

authSocialRouter.get('/auth/me', requireAuth, async (req: AuthedRequest, res) => {
  const userRes = await query(
    `SELECT u.id, u.email, u.role, u.is_age_verified, u.referral_code,
            COALESCE(w.balance_coins, 0) AS coin_balance
     FROM users u
     LEFT JOIN coin_wallets w ON w.user_id = u.id
     WHERE u.id = $1`,
    [req.user!.userId]
  );
  res.json({ success: true, user: userRes.rows[0] || null });
});

authSocialRouter.post('/auth/parental-pin', requireAuth, async (req: AuthedRequest, res) => {
  const schema = z.object({ profileId: z.string().uuid(), pin: z.string().regex(/^\d{4}$/), action: z.enum(['SET', 'VERIFY']) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, errors: parsed.error.flatten() });
    return;
  }

  if (parsed.data.action === 'SET') {
    const pinHash = hashPin(parsed.data.pin);
    await query(
      `UPDATE user_profiles SET parental_pin_hash = $1 WHERE id = $2 AND user_id = $3`,
      [pinHash, parsed.data.profileId, req.user!.userId]
    );
    res.json({ success: true, configured: true });
    return;
  }

  const profileRes = await query(
    `SELECT parental_pin_hash FROM user_profiles WHERE id = $1 AND user_id = $2`,
    [parsed.data.profileId, req.user!.userId]
  );
  const hash = profileRes.rows[0]?.parental_pin_hash;
  if (!hash || !verifyPin(parsed.data.pin, hash)) {
    res.status(403).json({ success: false, verified: false, message: 'Invalid 4-digit Parental PIN' });
    return;
  }
  res.json({ success: true, verified: true });
});

// Channels & Subscriptions
authSocialRouter.get('/channels/:handle', async (req, res) => {
  const chRes = await query(
    `SELECT id, handle, name, description, avatar_url, banner_url, is_verified, subscriber_count, total_views
     FROM channels WHERE LOWER(handle) = LOWER($1)`,
    [req.params.handle]
  );
  if (!chRes.rows[0]) {
    res.status(404).json({ success: false, message: 'Channel not found' });
    return;
  }
  const videosRes = await query(
    `SELECT id, title, thumbnail_url, duration_sec, views_count, likes_count, is_short, age_rating, published_at
     FROM videos WHERE channel_id = $1 AND state = 'PUBLISHED' AND visibility = 'PUBLIC'
     ORDER BY published_at DESC NULLS LAST LIMIT 50`,
    [chRes.rows[0].id]
  );
  res.json({ success: true, channel: chRes.rows[0], videos: videosRes.rows });
});

authSocialRouter.post('/channels/:channelId/subscribe', requireAuth, async (req: AuthedRequest, res) => {
  const { channelId } = req.params;
  const userId = req.user!.userId;
  const result = await withTransaction(async (client) => {
    const ins = await client.query(
      `INSERT INTO channel_subscriptions (user_id, channel_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING id`,
      [userId, channelId]
    );
    if (ins.rowCount && ins.rowCount > 0) {
      await client.query(`UPDATE channels SET subscriber_count = subscriber_count + 1 WHERE id = $1`, [channelId]);
    }
    const ch = await client.query(`SELECT subscriber_count FROM channels WHERE id = $1`, [channelId]);
    return { subscribed: true, subscriberCount: ch.rows[0]?.subscriber_count || 0 };
  });
  res.json({ success: true, ...result });
});

authSocialRouter.delete('/channels/:channelId/subscribe', requireAuth, async (req: AuthedRequest, res) => {
  const { channelId } = req.params;
  const userId = req.user!.userId;
  const result = await withTransaction(async (client) => {
    const del = await client.query(
      `DELETE FROM channel_subscriptions WHERE user_id = $1 AND channel_id = $2 RETURNING id`,
      [userId, channelId]
    );
    if (del.rowCount && del.rowCount > 0) {
      await client.query(`UPDATE channels SET subscriber_count = GREATEST(0, subscriber_count - 1) WHERE id = $1`, [channelId]);
    }
    const ch = await client.query(`SELECT subscriber_count FROM channels WHERE id = $1`, [channelId]);
    return { subscribed: false, subscriberCount: ch.rows[0]?.subscriber_count || 0 };
  });
  res.json({ success: true, ...result });
});

// Comments (Threaded, Pinned, Owned Delete)
authSocialRouter.get('/comments/video/:videoId', async (req, res) => {
  const rows = await query(
    `SELECT c.id, c.video_id, c.parent_id, c.user_id, c.content, c.likes_count, c.is_pinned, c.created_at,
            u.email
     FROM comments c
     JOIN users u ON u.id = c.user_id
     WHERE c.video_id = $1 AND c.is_deleted = false
     ORDER BY c.is_pinned DESC, c.likes_count DESC, c.created_at DESC
     LIMIT 200`,
    [req.params.videoId]
  );
  res.json({ success: true, comments: rows.rows });
});

authSocialRouter.post('/comments/video/:videoId', requireAuth, async (req: AuthedRequest, res) => {
  const schema = z.object({ text: z.string().min(1).max(3000), parentId: z.string().uuid().optional() });
  const parsed = schema.safeParse({
    text: req.body?.text || req.body?.content,
    parentId: req.body?.parentId,
  });
  if (!parsed.success) {
    res.status(400).json({ success: false, errors: parsed.error.flatten() });
    return;
  }
  const comment = await withTransaction(async (client) => {
    const ins = await client.query(
      `INSERT INTO comments (video_id, parent_id, user_id, content) VALUES ($1, $2, $3, $4) RETURNING *`,
      [req.params.videoId, parsed.data.parentId || null, req.user!.userId, parsed.data.text]
    );
    await client.query(`UPDATE videos SET comments_count = comments_count + 1 WHERE id = $1`, [req.params.videoId]);
    return ins.rows[0];
  });
  res.status(201).json({ success: true, comment });
});

authSocialRouter.delete('/comments/:commentId', requireAuth, async (req: AuthedRequest, res) => {
  const existing = await query(`SELECT id, user_id, video_id FROM comments WHERE id = $1`, [req.params.commentId]);
  const c = existing.rows[0];
  if (!c) {
    res.status(404).json({ success: false, message: 'Comment not found' });
    return;
  }
  if (!isOwnerOrAdmin(c.user_id, req.user!.userId, req.user!.role)) {
    res.status(403).json({ success: false, message: 'Forbidden: cannot delete another user comment' });
    return;
  }
  await withTransaction(async (client) => {
    await client.query(`UPDATE comments SET is_deleted = true WHERE id = $1`, [c.id]);
    await client.query(`UPDATE videos SET comments_count = GREATEST(0, comments_count - 1) WHERE id = $1`, [c.video_id]);
  });
  res.json({ success: true });
});

// Likes / Dislikes / Playlists / History / Watch Later / Notifications
authSocialRouter.post('/social/video/:videoId/:action(like|dislike)', requireAuth, async (req: AuthedRequest, res) => {
  const isLike = req.params.action === 'like';
  const { videoId } = req.params;
  const userId = req.user!.userId;
  await withTransaction(async (client) => {
    const prev = await client.query(
      `SELECT is_like FROM video_reactions WHERE video_id = $1 AND user_id = $2`,
      [videoId, userId]
    );
    if (!prev.rows[0]) {
      await client.query(
        `INSERT INTO video_reactions (video_id, user_id, is_like) VALUES ($1, $2, $3)`,
        [videoId, userId, isLike]
      );
      await client.query(
        `UPDATE videos SET ${isLike ? 'likes_count = likes_count + 1' : 'dislikes_count = dislikes_count + 1'} WHERE id = $1`,
        [videoId]
      );
    } else if (prev.rows[0].is_like !== isLike) {
      await client.query(
        `UPDATE video_reactions SET is_like = $3 WHERE video_id = $1 AND user_id = $2`,
        [videoId, userId, isLike]
      );
      await client.query(
        `UPDATE videos SET likes_count = GREATEST(0, likes_count + $2), dislikes_count = GREATEST(0, dislikes_count + $3) WHERE id = $1`,
        [videoId, isLike ? 1 : -1, isLike ? -1 : 1]
      );
    }
  });
  res.json({ success: true, isLike });
});

authSocialRouter.get('/social/playlists', requireAuth, async (req: AuthedRequest, res) => {
  const result = await query(`SELECT * FROM playlists WHERE user_id = $1 ORDER BY updated_at DESC`, [req.user!.userId]);
  res.json({ success: true, playlists: result.rows });
});

authSocialRouter.post('/social/playlists', requireAuth, async (req: AuthedRequest, res) => {
  const schema = z.object({ title: z.string().min(1).max(120), isPrivate: z.boolean().default(false) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, errors: parsed.error.flatten() });
    return;
  }
  const result = await query(
    `INSERT INTO playlists (user_id, title, visibility) VALUES ($1, $2, $3) RETURNING *`,
    [req.user!.userId, parsed.data.title, parsed.data.isPrivate ? 'PRIVATE' : 'PUBLIC']
  );
  res.status(201).json({ success: true, playlist: result.rows[0] });
});

authSocialRouter.get('/social/history', requireAuth, async (req: AuthedRequest, res) => {
  const result = await query(
    `SELECT h.*, v.title, v.thumbnail_url, v.duration_sec AS video_duration_sec
     FROM watch_history h
     JOIN videos v ON v.id = h.video_id
     WHERE h.user_id = $1
     ORDER BY h.viewed_at DESC LIMIT 100`,
    [req.user!.userId]
  );
  res.json({ success: true, history: result.rows });
});

authSocialRouter.post('/social/history', requireAuth, async (req: AuthedRequest, res) => {
  const schema = z.object({ videoId: z.string().uuid(), progressSeconds: z.number().nonnegative(), durationSeconds: z.number().nonnegative().optional() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, errors: parsed.error.flatten() });
    return;
  }
  await query(
    `INSERT INTO watch_history (user_id, video_id, last_position_sec, duration_sec, viewed_at)
     VALUES ($1, $2, $3, $4, NOW())
     ON CONFLICT (user_id, video_id)
     DO UPDATE SET last_position_sec = EXCLUDED.last_position_sec, duration_sec = EXCLUDED.duration_sec, viewed_at = NOW()`,
    [req.user!.userId, parsed.data.videoId, parsed.data.progressSeconds, parsed.data.durationSeconds || 0]
  );
  res.json({ success: true });
});

authSocialRouter.get('/social/watch-later', requireAuth, async (req: AuthedRequest, res) => {
  const result = await query(
    `SELECT w.added_at, v.id, v.title, v.thumbnail_url, v.duration_sec
     FROM watch_later w
     JOIN videos v ON v.id = w.video_id
     WHERE w.user_id = $1 ORDER BY w.added_at DESC`,
    [req.user!.userId]
  );
  res.json({ success: true, items: result.rows });
});

authSocialRouter.post('/social/watch-later', requireAuth, async (req: AuthedRequest, res) => {
  const videoId = req.body?.videoId;
  if (!videoId) {
    res.status(400).json({ success: false, message: 'videoId required' });
    return;
  }
  const existing = await query(`SELECT 1 FROM watch_later WHERE user_id = $1 AND video_id = $2`, [req.user!.userId, videoId]);
  if (existing.rowCount && existing.rowCount > 0) {
    await query(`DELETE FROM watch_later WHERE user_id = $1 AND video_id = $2`, [req.user!.userId, videoId]);
    res.json({ success: true, saved: false });
  } else {
    await query(`INSERT INTO watch_later (user_id, video_id) VALUES ($1, $2)`, [req.user!.userId, videoId]);
    res.json({ success: true, saved: true });
  }
});

authSocialRouter.get('/social/notifications', requireAuth, async (req: AuthedRequest, res) => {
  const result = await query(
    `SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
    [req.user!.userId]
  );
  res.json({ success: true, notifications: result.rows });
});

authSocialRouter.put('/social/notifications/read-all', requireAuth, async (req: AuthedRequest, res) => {
  await query(`UPDATE notifications SET is_read = true WHERE user_id = $1`, [req.user!.userId]);
  res.json({ success: true });
});
