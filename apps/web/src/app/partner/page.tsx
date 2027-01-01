export default function PartnerPortalPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white">Creator &amp; Studio Partner Portal</h1>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
          <p className="text-xs text-zinc-400">Verified Watch Minutes (MTD)</p>
          <p className="mt-1 text-2xl font-bold text-white">142,800</p>
        </div>
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
          <p className="text-xs text-zinc-400">Estimated Net Payout (INR)</p>
          <p className="mt-1 text-2xl font-bold text-emerald-400">₹48,920</p>
        </div>
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
          <p className="text-xs text-zinc-400">Copyright Strikes</p>
          <p className="mt-1 text-2xl font-bold text-white">0 / 3</p>
        </div>
      </div>
      <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-6">
        <h2 className="text-lg font-semibold text-white">4-Step Guided Rights &amp; Upload Wizard</h2>
        <p className="mt-1 text-sm text-zinc-400">
          1. Metadata &amp; IT Rules 2021 Age Rating → 2. Rights Proof &amp; E-Sign Rev-Share → 3. Direct-to-R2 Master + WebVTT Upload → 4. Live FFmpeg ABR Transcoding.
        </p>
      </div>
    </div>
  );
}
