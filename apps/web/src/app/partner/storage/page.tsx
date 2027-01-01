export default function PartnerStorageByosPage() {
  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-white">Partner BYOS Storage Connector</h1>
        <span className="rounded-full bg-emerald-500/20 px-3 py-1 text-xs font-semibold text-emerald-300">
          +5% REV-SHARE BONUS ACTIVE
        </span>
      </div>
      <p className="text-sm text-zinc-400">
        Connect your own Cloudflare R2 (10 GB Free), Backblaze B2 (10 GB Free), or S3/MinIO bucket. Credentials are encrypted at rest with AES-256-GCM. HYPER STREAM handles discovery, compliance, AES-128 key gating, ads, and payouts.
      </p>
      <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-6 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs text-zinc-400 mb-1">Provider</label>
            <select className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white">
              <option value="CLOUDFLARE_R2">Cloudflare R2 (10 GB Free, $0 Egress)</option>
              <option value="BACKBLAZE_B2">Backblaze B2 (10 GB Free)</option>
              <option value="AWS_S3">AWS S3 / Compatible</option>
              <option value="MINIO">Self-Hosted MinIO</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-zinc-400 mb-1">Bucket Name</label>
            <input type="text" placeholder="my-studio-media" className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white" />
          </div>
        </div>
        <button className="rounded-lg bg-red-600 px-5 py-2 text-sm font-semibold text-white hover:bg-red-500">
          Verify &amp; Encrypt Bucket Credentials
        </button>
      </div>
    </div>
  );
}
