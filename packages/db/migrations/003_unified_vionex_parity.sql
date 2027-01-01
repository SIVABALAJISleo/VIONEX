-- ==============================================================================
-- 003: Unified VIONEX YouTube-Parity + HYPER STREAM / HYPER-VAULT Extensions
-- Parent Company: HYPER TECHNOLOGIES | Founder: S. Sivabalaji
-- ==============================================================================

-- 1. Channels & Channel Team Members
CREATE TABLE IF NOT EXISTS channels (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  handle TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  avatar_url TEXT,
  banner_url TEXT,
  is_verified BOOLEAN NOT NULL DEFAULT false,
  subscriber_count BIGINT NOT NULL DEFAULT 0 CHECK (subscriber_count >= 0),
  total_views BIGINT NOT NULL DEFAULT 0 CHECK (total_views >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS channel_members (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  channel_id UUID NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('OWNER', 'MANAGER', 'EDITOR', 'MODERATOR', 'VIEWER')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (channel_id, user_id)
);

CREATE TABLE IF NOT EXISTS channel_subscriptions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  notifications_enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, channel_id)
);

-- 2. Unified Video Assets (supports YouTube VOD, Shorts, Micro-Dramas, and OTT Movies)
CREATE TABLE IF NOT EXISTS videos (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  channel_id UUID NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  rights_agreement_id UUID REFERENCES rights_agreements(id) ON DELETE RESTRICT,
  provenance_tag TEXT NOT NULL DEFAULT 'CREATOR_UGC' CHECK (provenance_tag IN ('OWNED_ORIGINAL', 'LICENSED_REVSHARE', 'CREATOR_UGC', 'CREATIVE_COMMONS', 'PUBLIC_DOMAIN')),
  age_rating TEXT NOT NULL DEFAULT 'U' CHECK (age_rating IN ('U', 'U/A 7+', 'U/A 13+', 'U/A 16+', 'A')),
  descriptors TEXT[] NOT NULL DEFAULT '{}',
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'General',
  language TEXT NOT NULL DEFAULT 'en',
  tags TEXT[] NOT NULL DEFAULT '{}',
  is_short BOOLEAN NOT NULL DEFAULT false,
  format TEXT NOT NULL DEFAULT 'LANDSCAPE' CHECK (format IN ('LANDSCAPE', 'VERTICAL')),
  visibility TEXT NOT NULL DEFAULT 'PUBLIC' CHECK (visibility IN ('PUBLIC', 'UNLISTED', 'PRIVATE', 'SCHEDULED', 'MEMBERS_ONLY')),
  state TEXT NOT NULL DEFAULT 'CREATED' CHECK (state IN ('CREATED', 'UPLOADING', 'QUARANTINED', 'SCANNING_CONTENT_ID', 'PROCESSING', 'TRANSCODING', 'PUBLISHED', 'REJECTED', 'TAKEDOWN')),
  duration_sec DOUBLE PRECISION NOT NULL DEFAULT 0,
  original_filesize BIGINT NOT NULL DEFAULT 0,
  hls_master_url TEXT,
  hls_pool_id TEXT REFERENCES storage_pools(id) ON DELETE SET NULL,
  aes_key_id TEXT,
  thumbnail_url TEXT,
  storyboard_vtt_url TEXT,
  chapters_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  multi_audio_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  subtitles_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  has_captions BOOLEAN NOT NULL DEFAULT false,
  views_count BIGINT NOT NULL DEFAULT 0,
  likes_count BIGINT NOT NULL DEFAULT 0,
  dislikes_count BIGINT NOT NULL DEFAULT 0,
  comments_count BIGINT NOT NULL DEFAULT 0,
  content_id_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (content_id_status IN ('PENDING', 'CLEAN', 'CLAIMED', 'BLOCKED')),
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_videos_channel_pub ON videos(channel_id, state, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_videos_shorts_pub ON videos(is_short, state, visibility, published_at DESC);

-- 3. Engagement: Reactions, Threaded Comments, Playlists, History, Watch Later, Notifications
CREATE TABLE IF NOT EXISTS video_reactions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  video_id UUID NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  is_like BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (video_id, user_id)
);

CREATE TABLE IF NOT EXISTS comments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  video_id UUID NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  parent_id UUID REFERENCES comments(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL CHECK (char_length(content) <= 3000),
  likes_count INTEGER NOT NULL DEFAULT 0,
  is_pinned BOOLEAN NOT NULL DEFAULT false,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_comments_video ON comments(video_id, is_deleted, is_pinned DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS comment_reactions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  comment_id UUID NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  is_like BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (comment_id, user_id)
);

CREATE TABLE IF NOT EXISTS playlists (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id UUID REFERENCES channels(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  visibility TEXT NOT NULL DEFAULT 'PUBLIC' CHECK (visibility IN ('PUBLIC', 'UNLISTED', 'PRIVATE')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS playlist_items (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  playlist_id UUID NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
  video_id UUID NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (playlist_id, video_id)
);

CREATE TABLE IF NOT EXISTS watch_history (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  video_id UUID NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  last_position_sec DOUBLE PRECISION NOT NULL DEFAULT 0,
  duration_sec DOUBLE PRECISION NOT NULL DEFAULT 0,
  viewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, video_id)
);

CREATE TABLE IF NOT EXISTS watch_later (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  video_id UUID NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, video_id)
);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('NEW_UPLOAD', 'COMMENT', 'REPLY', 'LIKE', 'SUBSCRIPTION', 'LIVE_START', 'COMPLIANCE_SLA', 'PAYOUT', 'COPYRIGHT_CLAIM', 'WINBACK')),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  link_url TEXT,
  is_read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Live Streaming (MediaMTX RTMP/SRT/WebRTC -> LL-HLS + DVR + WebSocket SuperChat)
CREATE TABLE IF NOT EXISTS live_streams (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  channel_id UUID NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'Live',
  stream_key_hash TEXT UNIQUE NOT NULL,
  stream_key_prefix TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'IDLE' CHECK (state IN ('IDLE', 'STARTING', 'LIVE', 'ENDED', 'TERMINATED')),
  rtmp_ingest_url TEXT NOT NULL,
  hls_playback_url TEXT,
  dvr_enabled BOOLEAN NOT NULL DEFAULT true,
  concurrent_viewers INTEGER NOT NULL DEFAULT 0,
  peak_viewers INTEGER NOT NULL DEFAULT 0,
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS live_chat_messages (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  live_stream_id UUID NOT NULL REFERENCES live_streams(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL,
  sender_name TEXT NOT NULL,
  sender_role TEXT NOT NULL DEFAULT 'VIEWER',
  content TEXT NOT NULL CHECK (char_length(content) <= 500),
  superchat_coins INTEGER NOT NULL DEFAULT 0 CHECK (superchat_coins >= 0),
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Content ID Reference Fingerprints & Matches
CREATE TABLE IF NOT EXISTS copyright_references (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  rights_owner TEXT NOT NULL,
  title TEXT NOT NULL,
  duration_sec INTEGER NOT NULL DEFAULT 0,
  acoustic_fingerprint BIGINT[] NOT NULL DEFAULT '{}',
  visual_dhashes TEXT[] NOT NULL DEFAULT '{}',
  policy TEXT NOT NULL DEFAULT 'MONETIZE' CHECK (policy IN ('MONETIZE', 'TRACK', 'BLOCK')),
  territories TEXT[] NOT NULL DEFAULT ARRAY['GLOBAL'],
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS copyright_matches (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  reference_id UUID NOT NULL REFERENCES copyright_references(id) ON DELETE CASCADE,
  video_id UUID NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  match_start_sec DOUBLE PRECISION NOT NULL,
  match_end_sec DOUBLE PRECISION NOT NULL,
  confidence_score NUMERIC(5,4) NOT NULL CHECK (confidence_score BETWEEN 0 AND 1),
  policy_applied TEXT NOT NULL CHECK (policy_applied IN ('MONETIZE', 'TRACK', 'BLOCK')),
  status TEXT NOT NULL DEFAULT 'CLAIMED' CHECK (status IN ('CLAIMED', 'DISPUTED', 'RELEASED', 'TAKEDOWN')),
  dispute_reason TEXT,
  counter_notice_at TIMESTAMPTZ,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Self-Serve Direct Sponsor Ad Campaign Manager
CREATE TABLE IF NOT EXISTS ad_campaigns (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  advertiser_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  ad_slot TEXT NOT NULL CHECK (ad_slot IN ('PRE_ROLL', 'MID_ROLL', 'REWARDED')),
  creative_video_url TEXT NOT NULL,
  click_through_url TEXT NOT NULL,
  target_languages TEXT[] NOT NULL DEFAULT ARRAY['en','hi','ta'],
  target_geos TEXT[] NOT NULL DEFAULT ARRAY['IN'],
  cpm_paise INTEGER NOT NULL CHECK (cpm_paise >= 100),
  budget_paise BIGINT NOT NULL CHECK (budget_paise >= 10000),
  spent_paise BIGINT NOT NULL DEFAULT 0,
  impressions_cap BIGINT NOT NULL DEFAULT 10000,
  impressions_served BIGINT NOT NULL DEFAULT 0,
  clicks_count BIGINT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'PENDING_REVIEW' CHECK (status IN ('PENDING_REVIEW', 'ACTIVE', 'PAUSED', 'COMPLETED', 'REJECTED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Referrals, GST/TDS Creator Invoices, TV Pairing & Push Queue
CREATE TABLE IF NOT EXISTS referral_events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  referrer_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  referred_user_id UUID UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_fingerprint_hash TEXT NOT NULL,
  reward_granted BOOLEAN NOT NULL DEFAULT false,
  bonus_coins INTEGER NOT NULL DEFAULT 50,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS creator_invoices (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  partner_payout_id UUID NOT NULL REFERENCES partner_payouts(id) ON DELETE CASCADE,
  invoice_number TEXT UNIQUE NOT NULL,
  gstin TEXT,
  gross_paise BIGINT NOT NULL,
  gst_paise BIGINT NOT NULL DEFAULT 0,
  tds_paise BIGINT NOT NULL,
  net_paise BIGINT NOT NULL,
  byos_bonus_paise BIGINT NOT NULL DEFAULT 0,
  pdf_url TEXT,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tv_pairing_codes (
  code TEXT PRIMARY KEY,
  device_name TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('ANDROID_TV', 'FIRE_TV', 'SAMSUNG_TIZEN', 'LG_WEBOS', 'JIO_STB')),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  approved_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
