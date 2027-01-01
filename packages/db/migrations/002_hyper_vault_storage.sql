-- ==============================================================================
-- HYPER-VAULT: Autonomous Multi-Tier Storage Fabric Schema
-- ==============================================================================

CREATE TABLE IF NOT EXISTS storage_pools (
  id TEXT PRIMARY KEY, -- e.g. 'r2_hot', 'oci_warm_block', 'oci_cold_object', 'b2_warm'
  provider TEXT NOT NULL CHECK (provider IN ('CLOUDFLARE_R2', 'OCI_BLOCK', 'OCI_OBJECT', 'BACKBLAZE_B2', 'BYOS', 'FEDERATED', 'EXTERNAL')),
  tier TEXT NOT NULL CHECK (tier IN ('HOT', 'WARM', 'COLD', 'BYOS', 'FEDERATED', 'PAID_SCALE')),
  max_bytes BIGINT NOT NULL CHECK (max_bytes > 0),
  used_bytes BIGINT NOT NULL DEFAULT 0 CHECK (used_bytes >= 0),
  reserved_bytes BIGINT NOT NULL DEFAULT 0 CHECK (reserved_bytes >= 0),
  monthly_read_ops BIGINT NOT NULL DEFAULT 0,
  monthly_write_ops BIGINT NOT NULL DEFAULT 0,
  soft_limit_pct INTEGER NOT NULL DEFAULT 85 CHECK (soft_limit_pct BETWEEN 1 AND 99),
  hard_limit_pct INTEGER NOT NULL DEFAULT 95 CHECK (hard_limit_pct BETWEEN 1 AND 100),
  egress_cost_per_gb_paise INTEGER NOT NULL DEFAULT 0,
  health_status TEXT NOT NULL DEFAULT 'HEALTHY' CHECK (health_status IN ('HEALTHY', 'DEGRADED', 'FULL', 'OFFLINE')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS partner_storage_buckets (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  partner_id UUID NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('CLOUDFLARE_R2', 'BACKBLAZE_B2', 'AWS_S3', 'MINIO')),
  bucket_name TEXT NOT NULL,
  endpoint_url TEXT NOT NULL,
  public_cdn_domain TEXT,
  encrypted_credentials TEXT NOT NULL, -- AES-256-GCM encrypted JSON
  verified_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACTIVE', 'REVOKED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS content_blobs (
  sha256_hash TEXT PRIMARY KEY,
  pool_id TEXT NOT NULL REFERENCES storage_pools(id) ON DELETE RESTRICT,
  object_key TEXT NOT NULL,
  byte_size BIGINT NOT NULL CHECK (byte_size >= 0),
  codec TEXT NOT NULL DEFAULT 'h264_aac',
  ref_count INTEGER NOT NULL DEFAULT 1 CHECK (ref_count >= 0),
  heat_score NUMERIC(12,4) NOT NULL DEFAULT 0,
  last_accessed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_content_blobs_heat ON content_blobs(pool_id, heat_score DESC);

CREATE TABLE IF NOT EXISTS asset_renditions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  episode_id UUID NOT NULL REFERENCES episodes(id) ON DELETE CASCADE,
  resolution TEXT NOT NULL, -- '480p', '720p', '1080p', '540x960'
  codec TEXT NOT NULL DEFAULT 'h264',
  bitrate_kbps INTEGER NOT NULL,
  manifest_blob_id TEXT REFERENCES content_blobs(sha256_hash) ON DELETE RESTRICT,
  segment_count INTEGER NOT NULL DEFAULT 0,
  total_bytes BIGINT NOT NULL DEFAULT 0,
  pool_id TEXT NOT NULL REFERENCES storage_pools(id) ON DELETE RESTRICT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (episode_id, resolution, codec)
);

CREATE TABLE IF NOT EXISTS storage_migration_jobs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  blob_id TEXT NOT NULL REFERENCES content_blobs(sha256_hash) ON DELETE CASCADE,
  from_pool_id TEXT NOT NULL REFERENCES storage_pools(id),
  to_pool_id TEXT NOT NULL REFERENCES storage_pools(id),
  status TEXT NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED', 'COPYING', 'VERIFYING', 'COMPLETED', 'FAILED')),
  checksum_ok BOOLEAN NOT NULL DEFAULT false,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS finops_snapshots (
  snapshot_date DATE PRIMARY KEY DEFAULT CURRENT_DATE,
  total_gb_stored NUMERIC(12,3) NOT NULL DEFAULT 0,
  free_gb_used NUMERIC(12,3) NOT NULL DEFAULT 0,
  byos_gb_used NUMERIC(12,3) NOT NULL DEFAULT 0,
  paid_gb_used NUMERIC(12,3) NOT NULL DEFAULT 0,
  p2p_offload_pct NUMERIC(5,2) NOT NULL DEFAULT 0,
  revenue_paise BIGINT NOT NULL DEFAULT 0,
  storage_cost_paise BIGINT NOT NULL DEFAULT 0,
  gross_margin_pct NUMERIC(5,2) NOT NULL DEFAULT 100,
  active_mode TEXT NOT NULL DEFAULT 'MODE_0_STRICT_FREE' CHECK (active_mode IN ('MODE_0_STRICT_FREE', 'MODE_1_PROFIT_GRADUATED', 'MODE_2_ENTERPRISE_MULTI_REGION'))
);

-- Seed default legitimate free-tier pools (1 account per provider)
INSERT INTO storage_pools (id, provider, tier, max_bytes, egress_cost_per_gb_paise)
VALUES
  ('r2_hot', 'CLOUDFLARE_R2', 'HOT', 10737418240, 0),          -- 10 GB Free
  ('oci_warm_block', 'OCI_BLOCK', 'WARM', 214748364800, 0),    -- 200 GB Always Free
  ('oci_cold_object', 'OCI_OBJECT', 'COLD', 21474836480, 0),   -- 20 GB Always Free
  ('b2_warm', 'BACKBLAZE_B2', 'WARM', 10737418240, 0),         -- 10 GB Free
  ('byos_partner', 'BYOS', 'BYOS', 10995116277760, 0),         -- Partner-funded N-scale
  ('external_cleared', 'EXTERNAL', 'COLD', 10995116277760, 0)  -- Zero-byte cleared pointers
ON CONFLICT (id) DO NOTHING;
