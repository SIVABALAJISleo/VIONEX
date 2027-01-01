export default function AdminDashboardPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white">Executive Admin Command Center</h1>
      <div className="grid gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
          <p className="text-xs text-zinc-400">DAU / MAU Stickiness</p>
          <p className="mt-1 text-2xl font-bold text-white">38.4%</p>
        </div>
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
          <p className="text-xs text-zinc-400">Monthly Churn</p>
          <p className="mt-1 text-2xl font-bold text-emerald-400">5.2%</p>
        </div>
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
          <p className="text-xs text-zinc-400">P2P Bandwidth Offload</p>
          <p className="mt-1 text-2xl font-bold text-sky-400">61.8%</p>
        </div>
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
          <p className="text-xs text-zinc-400">Open Grievance SLAs</p>
          <p className="mt-1 text-2xl font-bold text-amber-400">0 Red / 1 Green</p>
        </div>
      </div>
    </div>
  );
}
