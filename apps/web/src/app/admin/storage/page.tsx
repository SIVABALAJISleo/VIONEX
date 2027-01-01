export default function AdminStorageFinOpsPage() {
  const pools = [
    { id: 'r2_hot', provider: 'Cloudflare R2 (Hot)', used: '4.2 GB', max: '10 GB', pct: 42 },
    { id: 'oci_warm_block', provider: 'OCI Always Free Block (Warm)', used: '68.0 GB', max: '200 GB', pct: 34 },
    { id: 'oci_cold_object', provider: 'OCI Always Free Object (Cold)', used: '3.1 GB', max: '20 GB', pct: 15.5 },
    { id: 'b2_warm', provider: 'Backblaze B2 (Warm)', used: '1.8 GB', max: '10 GB', pct: 18 },
    { id: 'byos_partner', provider: 'Creator BYOS Federation', used: '140.0 GB', max: 'Unlimited', pct: 100 },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-white">HYPER-VAULT FinOps &amp; Storage Command Center</h1>
        <span className="rounded-full bg-emerald-500/20 px-3 py-1 text-xs font-semibold text-emerald-300">
          MODE_0_STRICT_FREE • ₹0/MO INFRA
        </span>
      </div>

      <div className="grid gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
          <p className="text-xs text-zinc-400">Compression Savings (CRF + AV1)</p>
          <p className="mt-1 text-2xl font-bold text-emerald-400">64.2%</p>
        </div>
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
          <p className="text-xs text-zinc-400">P2P Swarm Offload</p>
          <p className="mt-1 text-2xl font-bold text-sky-400">61.8%</p>
        </div>
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
          <p className="text-xs text-zinc-400">Cost Per Watched Hour</p>
          <p className="mt-1 text-2xl font-bold text-white">₹0.00</p>
        </div>
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
          <p className="text-xs text-zinc-400">Profit Auto-Scale Gate (5x)</p>
          <p className="mt-1 text-2xl font-bold text-amber-400">LOCKED (Safe)</p>
        </div>
      </div>

      <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-6 space-y-4">
        <h2 className="text-lg font-semibold text-white">Storage Pool Utilization &amp; Hard-Cap Guards (95%)</h2>
        <div className="space-y-3">
          {pools.map((p) => (
            <div key={p.id} className="space-y-1">
              <div className="flex justify-between text-xs text-zinc-300">
                <span>{p.provider}</span>
                <span>{p.used} / {p.max}</span>
              </div>
              <div className="h-2 w-full rounded-full bg-zinc-800">
                <div className="h-2 rounded-full bg-red-600" style={{ width: `${p.pct}%` }} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
