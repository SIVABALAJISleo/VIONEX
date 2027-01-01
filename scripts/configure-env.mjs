import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const envPath = path.resolve(process.cwd(), '.env');
if (fs.existsSync(envPath)) {
  console.log('[configure-env] .env already exists; refusing to overwrite existing secrets.');
  process.exit(0);
}

const randHex = (bytes = 32) => crypto.randomBytes(bytes).toString('hex');

const contents = `# Generated locally with CSPRNG secrets (gitignored — NEVER commit)
NODE_ENV=development
DATABASE_URL="postgresql://hyper:hyper_secret_pass@localhost:5432/hyperstream?schema=public"
REDIS_URL="redis://localhost:6379"

JWT_SECRET="${randHex(32)}"
JWT_ACCESS_SECRET="${randHex(32)}"
JWT_REFRESH_SECRET="${randHex(32)}"
COOKIE_SECRET="${randHex(32)}"
AES_MASTER_KEY_SECRET="${randHex(32)}"
BYOS_ENCRYPTION_KEY="${randHex(32)}"
MEDIAMTX_WEBHOOK_SECRET="${randHex(32)}"

# Operator-owned external credentials (fill securely via Read-Host -AsSecureString)
CASHFREE_ENV="SANDBOX"
CASHFREE_APP_ID=""
CASHFREE_SECRET_KEY=""
CASHFREE_WEBHOOK_SECRET=""

R2_ACCOUNT_ID=""
R2_ACCESS_KEY_ID=""
R2_SECRET_ACCESS_KEY=""
R2_BUCKET_NAME="hyperstream-hot"

OCI_NAMESPACE=""
OCI_S3_ACCESS_KEY_ID=""
OCI_S3_SECRET_ACCESS_KEY=""
OCI_COLD_BUCKET_NAME="hyperstream-cold"

B2_KEY_ID=""
B2_APPLICATION_KEY=""
B2_BUCKET_NAME="hyperstream-warm"

ALLOW_PROFIT_AUTO_SCALE=false
BYOS_REVSHARE_BONUS_BPS=500
`;

fs.writeFileSync(envPath, contents, { mode: 0o600 });
console.log('[configure-env] Created gitignored .env with strong CSPRNG internal secrets (values not printed).');
