-- ==============================================================================
-- HYPER STREAM — Production PostgreSQL + pgvector Schema
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "vector";

-- 1. Tenants (B2B White-Label / Aggregator Mode)
CREATE TABLE IF NOT EXISTS tenants (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  custom_domain TEXT UNIQUE,
  branding_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  platform_fee_bps INTEGER NOT NULL DEFAULT 1500 CHECK (platform_fee_bps >= 0 AND platform_fee_bps <= 10000),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Users & Multi-Profile Support
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  email TEXT NOT NULL,
  phone TEXT,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'USER' CHECK (role IN ('USER', 'PARTNER', 'COMPLIANCE_OFFICER', 'CONTENT_OPS', 'FINANCE_OPS', 'SUPER_ADMIN')),
  is_age_verified BOOLEAN NOT NULL DEFAULT false,
  referral_code TEXT UNIQUE NOT NULL,
  referred_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, email)
);

CREATE TABLE IF NOT EXISTS user_profiles (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  avatar_url TEXT,
  is_kids_mode BOOLEAN NOT NULL DEFAULT false,
  parental_pin_hash TEXT,
  preferred_languages TEXT[] NOT NULL DEFAULT ARRAY['en', 'hi', 'ta'],
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Partners & Rights Agreements
CREATE TABLE IF NOT EXISTS partners (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  legal_name TEXT NOT NULL,
  partner_type TEXT NOT NULL CHECK (partner_type IN ('INDIE_STUDIO', 'AGGREGATOR', 'CREATOR_UGC')),
  kyc_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (kyc_status IN ('PENDING', 'VERIFIED', 'REJECTED', 'FROZEN')),
  payout_upi_id TEXT,
  payout_bank_json JSONB,
  strike_count INTEGER NOT NULL DEFAULT 0 CHECK (strike_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rights_agreements (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  partner_id UUID NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
  agreement_type TEXT NOT NULL CHECK (agreement_type IN ('NON_EXCLUSIVE_REVSHARE', 'EXCLUSIVE_ORIGINAL', 'CREATOR_UGC', 'AGGREGATOR_FEED')),
  provenance_tag TEXT NOT NULL CHECK (provenance_tag IN ('OWNED_ORIGINAL', 'LICENSED_REVSHARE', 'CREATOR_UGC', 'CREATIVE_COMMONS', 'PUBLIC_DOMAIN')),
  rev_share_bps INTEGER NOT NULL CHECK (rev_share_bps >= 0 AND rev_share_bps <= 10000),
  territories TEXT[] NOT NULL DEFAULT ARRAY['IN', 'GLOBAL'],
  valid_from TIMESTAMPTZ NOT NULL,
  valid_until TIMESTAMPTZ,
  signed_ip TEXT NOT NULL,
  signed_hash TEXT NOT NULL,
  proof_file_url TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'EXPIRED', 'REVOKED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Catalog: Titles, Seasons, Episodes
CREATE TABLE IF NOT EXISTS titles (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  partner_id UUID NOT NULL REFERENCES partners(id) ON DELETE RESTRICT,
  rights_agreement_id UUID NOT NULL REFERENCES rights_agreements(id) ON DELETE RESTRICT,
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  synopsis TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('MOVIE', 'SERIES', 'MICRO_DRAMA', 'SHORT')),
  format TEXT NOT NULL CHECK (format IN ('LANDSCAPE', 'VERTICAL')),
  age_rating TEXT NOT NULL CHECK (age_rating IN ('U', 'U/A 7+', 'U/A 13+', 'U/A 16+', 'A')),
  descriptors TEXT[] NOT NULL DEFAULT '{}',
  language TEXT NOT NULL,
  genres TEXT[] NOT NULL DEFAULT '{}',
  access_tier TEXT NOT NULL CHECK (access_tier IN ('FREE_AVOD', 'SVOD', 'TVOD', 'COIN_UNLOCK')),
  tvod_price_paise INTEGER NOT NULL DEFAULT 0 CHECK (tvod_price_paise >= 0),
  coin_cost INTEGER NOT NULL DEFAULT 0 CHECK (coin_cost >= 0),
  poster_url TEXT,
  backdrop_url TEXT,
  trailer_url TEXT,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PENDING_COMPLIANCE', 'PUBLISHED', 'EXPIRED', 'QUARANTINED')),
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, slug)
);

CREATE TABLE IF NOT EXISTS seasons (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  title_id UUID NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
  season_number INTEGER NOT NULL CHECK (season_number > 0),
  name TEXT NOT NULL,
  UNIQUE (title_id, season_number)
);

CREATE TABLE IF NOT EXISTS episodes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  title_id UUID NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
  season_id UUID REFERENCES seasons(id) ON DELETE SET NULL,
  episode_number INTEGER NOT NULL CHECK (episode_number > 0),
  name TEXT NOT NULL,
  duration_sec INTEGER NOT NULL DEFAULT 0,
  is_free_preview BOOLEAN NOT NULL DEFAULT false,
  coin_cost INTEGER NOT NULL DEFAULT 0 CHECK (coin_cost >= 0),
  hls_master_url TEXT,
  aes_key_id TEXT,
  thumbnail_url TEXT,
  storyboard_vtt_url TEXT,
  vtt_tracks_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  has_captions BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (title_id, episode_number)
);

-- 5. Transcode Jobs
CREATE TABLE IF NOT EXISTS transcode_jobs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  episode_id UUID NOT NULL REFERENCES episodes(id) ON DELETE CASCADE,
  source_r2_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED')),
  renditions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  error_log TEXT,
  metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Watch Sessions & Telemetry
CREATE TABLE IF NOT EXISTS watch_sessions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  profile_id UUID NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
  episode_id UUID NOT NULL REFERENCES episodes(id) ON DELETE CASCADE,
  progress_sec INTEGER NOT NULL DEFAULT 0,
  watched_sec INTEGER NOT NULL DEFAULT 0,
  completed_bool BOOLEAN NOT NULL DEFAULT false,
  device_type TEXT NOT NULL DEFAULT 'WEB',
  avg_bitrate_kbps INTEGER NOT NULL DEFAULT 0,
  p2p_offload_ratio NUMERIC(5,4) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_watch_sessions_profile_ep ON watch_sessions(profile_id, episode_id);
CREATE INDEX IF NOT EXISTS idx_watch_sessions_ep_updated ON watch_sessions(episode_id, updated_at);

-- 7. AI Embeddings (pgvector 384-dim for all-MiniLM-L6-v2)
CREATE TABLE IF NOT EXISTS title_embeddings (
  title_id UUID PRIMARY KEY REFERENCES titles(id) ON DELETE CASCADE,
  embedding vector(384) NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_title_embeddings_hnsw ON title_embeddings USING hnsw (embedding vector_cosine_ops);

CREATE TABLE IF NOT EXISTS user_embeddings (
  profile_id UUID PRIMARY KEY REFERENCES user_profiles(id) ON DELETE CASCADE,
  embedding vector(384) NOT NULL,
  churn_risk_score NUMERIC(5,4) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Ad Events (AVOD / VAST / Direct Sponsor)
CREATE TABLE IF NOT EXISTS ad_events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  episode_id UUID NOT NULL REFERENCES episodes(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  ad_type TEXT NOT NULL CHECK (ad_type IN ('PRE_ROLL', 'MID_ROLL', 'REWARDED')),
  vast_provider TEXT NOT NULL,
  impression_verified BOOLEAN NOT NULL DEFAULT false,
  estimated_revenue_paise INTEGER NOT NULL DEFAULT 0 CHECK (estimated_revenue_paise >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Subscriptions (Cashfree PG v3)
CREATE TABLE IF NOT EXISTS subscriptions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL,
  cashfree_sub_id TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('TRIALING', 'ACTIVE', 'PAST_DUE', 'PAUSED', 'CANCELLED')),
  trial_end TIMESTAMPTZ,
  current_period_end TIMESTAMPTZ NOT NULL,
  mandate_active BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. Coin Wallets & Double-Entry Atomic Ledger
CREATE TABLE IF NOT EXISTS coin_wallets (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  balance_coins INTEGER NOT NULL DEFAULT 0 CHECK (balance_coins >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ledger_entries (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  account_id TEXT NOT NULL,
  debit_paise BIGINT NOT NULL DEFAULT 0 CHECK (debit_paise >= 0),
  credit_paise BIGINT NOT NULL DEFAULT 0 CHECK (credit_paise >= 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  reference_type TEXT NOT NULL,
  reference_id TEXT NOT NULL,
  idempotency_key TEXT UNIQUE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (debit_paise > 0 OR credit_paise > 0)
);

CREATE INDEX IF NOT EXISTS idx_ledger_account ON ledger_entries(account_id, created_at DESC);

-- 11. Partner Payouts
CREATE TABLE IF NOT EXISTS partner_payouts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  partner_id UUID NOT NULL REFERENCES partners(id) ON DELETE RESTRICT,
  period_month TEXT NOT NULL, -- YYYY-MM
  verified_watch_minutes BIGINT NOT NULL DEFAULT 0,
  ad_rev_share_paise BIGINT NOT NULL DEFAULT 0,
  svod_pool_share_paise BIGINT NOT NULL DEFAULT 0,
  tvod_share_paise BIGINT NOT NULL DEFAULT 0,
  tds_paise BIGINT NOT NULL DEFAULT 0,
  net_payout_paise BIGINT NOT NULL DEFAULT 0,
  payout_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (payout_status IN ('PENDING', 'PROCESSING', 'PAID', 'FAILED')),
  utr_reference TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (partner_id, period_month)
);

-- 12. Grievances & DMCA Takedown Requests (IT Rules 2021)
CREATE TABLE IF NOT EXISTS grievances (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  ticket_no TEXT UNIQUE NOT NULL,
  complainant_info JSONB NOT NULL,
  target_title_id UUID REFERENCES titles(id) ON DELETE SET NULL,
  category TEXT NOT NULL CHECK (category IN ('AGE_RATING', 'COPYRIGHT_DMCA', 'CONTENT_ETHICS', 'PRIVACY', 'OTHER')),
  description TEXT NOT NULL,
  acknowledged_at TIMESTAMPTZ,
  due_at TIMESTAMPTZ NOT NULL,
  resolved_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'ACKNOWLEDGED', 'IN_REVIEW', 'RESOLVED', 'REJECTED')),
  resolution_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 13. Immutable Compliance Audit Logs (3-Year Retention)
CREATE TABLE IF NOT EXISTS compliance_audit_logs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'compliance_audit_logs is append-only; UPDATE and DELETE are prohibited';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_compliance_audit_immutable ON compliance_audit_logs;
CREATE TRIGGER trg_compliance_audit_immutable
BEFORE UPDATE OR DELETE ON compliance_audit_logs
FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();

-- 14. Telecom / ISP Partner Bundles & Vouchers
CREATE TABLE IF NOT EXISTS partner_bundles (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  partner_name TEXT NOT NULL,
  api_key_hash TEXT UNIQUE NOT NULL,
  plan_id TEXT NOT NULL,
  max_activations INTEGER NOT NULL DEFAULT 10000,
  used_activations INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vouchers (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  bundle_id UUID NOT NULL REFERENCES partner_bundles(id) ON DELETE CASCADE,
  code TEXT UNIQUE NOT NULL,
  redeemed_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  redeemed_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
