# HYPER STREAM / VIONEX — Production Deployment Runbook
**Parent Company:** HYPER TECHNOLOGIES | **Founder:** S. Sivabalaji

## 1. Local One-Command Stack
```bash
cp .env.example .env
docker compose up --build
```
Services started:
- Web App (28 routes): `http://localhost:3000`
- Unified API + WebSocket Live Chat (`/ws/live-chat`): `http://localhost:4000`
- MediaMTX Live Ingest: RTMP `rtmp://localhost:1935/live`, LL-HLS `http://localhost:8888/live`, WebRTC `:8889`, SRT `:8890/udp`
- PostgreSQL 16 + `pgvector` (auto-runs `001`, `002`, `003` migrations)
- Redis 7 & FastAPI CPU AI Engine (`http://localhost:8000`)

## 2. ₹0-Idle Production Blueprint (OCI ARM Always Free + Cloudflare R2)
1. Provision 1 OCI ARM Always Free VM (`VM.Standard.A1.Flex`, 4 OCPU / 24 GB RAM, 200 GB Block Volume).
2. Create **one** Cloudflare R2 bucket (`hyperstream-hot`, 10 GB free, ₹0 egress) and **one** OCI Object Storage bucket (`hyperstream-cold`, 20 GB free).
3. Copy `.env.example` to `.env` and populate strong CSPRNG secrets (`openssl rand -hex 32`) for `JWT_ACCESS_SECRET`, `COOKIE_SECRET`, `AES_MASTER_KEY_SECRET`, `BYOS_ENCRYPTION_KEY`, and `MEDIAMTX_WEBHOOK_SECRET`.
4. Leave `ALLOW_PROFIT_AUTO_SCALE=false` so **HYPER-VAULT** locks in `MODE_0_STRICT_FREE` and never exceeds the 95% hard cap on any free-tier pool.
5. Expose port 3000 / 4000 / 8888 via Cloudflare Tunnel (`cloudflared`) with HTTPS and immutable cache headers for `*.m4s`.

## 3. External Accounts Required for Live Commercial Traffic
These cannot be mocked in code and must be supplied by the operator before public launch:
- Cloudflare R2 / Backblaze B2 / OCI Object Storage credentials (1 legitimate account per provider)
- Cashfree PG v3 production merchant App ID, Secret Key, and Webhook Secret (for INR / UPI Autopay)
- Custom domain + DNS on Cloudflare
- Optional (Phase 3+): Widevine / FairPlay DRM license server for major-studio catalogs, Android/iOS/TV store developer accounts
